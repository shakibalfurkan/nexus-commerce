import crypto from "crypto";
import { prisma } from "../../lib/prisma.js";
import { v5 as uuidv5 } from "uuid";
import config from "../../config/index.js";
import {
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  UnauthorizedError,
} from "@nexus/errors";
import { redis } from "../../lib/redis.js";
import logger from "../../utils/logger.js";
import {
  hashPassword,
  isPasswordMatched,
} from "../../utils/passwordHandler.js";
import generateOtp from "../../utils/otp/generateOtp.js";
import verifyOtp from "../../utils/otp/verifyOtp.js";
import checkOtpRestrictions from "../../utils/otp/checkOtpRestrictions.js";
import trackOtpRequests from "../../utils/otp/trackOtpRequests.js";
import { OtpPurpose, OTP_TTL_SECONDS } from "../../constant/otp.js";
import { OWNER_RESTORE_WINDOW_MS, RESTORE_OTP_TTL_SECONDS } from "../../constant/accountRestore.js";
import {
  PASSWORD_RESET_TOKEN_TTL_SECONDS,
  REFRESH_REUSE_GRACE_MS,
} from "../../constant/session.js";
import { otpKeys } from "../../utils/otp/otpKeys.js";
import {
  hashSha256Hex,
  hmacSha256Hex,
  safeEqualHex,
} from "../../utils/crypto.js";
import { identityKeys } from "../../utils/identityKeys.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import type { User as Credential } from "../../generated/prisma/client.js";
import type { PrismaTransaction } from "../../types/database.types.js";
import { emitDomainEvent } from "@nexus/kafka";
import { normalizeEmail } from "../../utils/email.js";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { AuthDomainEventTypes } from "@nexus/event-contracts";
import { buildJwtPayload } from "../../utils/token/buildJwtPayload.js";
import { issueAccessToken } from "../../utils/token/issueToken.js";
import { generateToken } from "../../utils/token/generateToken.js";
import verifyToken from "../../utils/token/verifyToken.js";
import {
  findRefreshTokenState,
  hashRefreshToken,
  issueRefreshToken,
  revokeRefreshToken,
  revokeTokenFamily,
  rotateRefreshToken,
  revokeAllRefreshTokens,
} from "../../repositories/refreshToken.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import * as UserRepository from "../../repositories/user.js";
import { provisionAccount } from "../users/provisionAccount.js";
import { assertValidRoleCombination } from "../users/userRoles.js";
import { UserService } from "../users/user.service.js";
import {
  checkLockout,
  handleFailedLogin,
  resetLoginAttempts,
} from "../../utils/handleLogin.js";
import type {
  IAuthResult,
  IRegisterSelfServiceInput,
  IRequestContext,
  ITokenRefreshResult,
  TClientSurface,
} from "./auth.interface.js";

/**
 * Shared auth logic — everything a login surface or role registration needs and
 * nothing role-specific:
 *
 *  - credential verification (exactly one password check per login)
 *  - session issuance / refresh / logout
 *  - email verification (fresh internal checks, no token claims)
 *  - password reset (also marks the email verified)
 *  - immediate account creation for customer/seller self-registration
 */

// ─── Constants ───

const DNS_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

/** Surface → reset page. A data map, not a chain of `if (clientType === …)`. */
const RESET_PAGE_BY_SURFACE: Record<TClientSurface, string> = {
  "customer-web": `${config.customer_client_url}/reset-password`,
  "seller-web": `${config.seller_client_url}/reset-password`,
  "admin-web": `${config.admin_client_url}/reset-password`,
};

type SessionIdentity = Pick<Credential, "id" | "email" | "role">;

// ─── Client surface guard (tamper detection) ───

/**
 * Each register/login route declares the surface it serves. A present-but-wrong
 * `X-Client-Type` is treated as tampering and recorded in the audit log; a
 * missing header is a plain 400.
 */
async function assertClientSurface(
  expected: TClientSurface,
  context: IRequestContext,
): Promise<void> {
  if (context.clientType === expected) {
    return;
  }

  if (context.clientType) {
    await writeAuditLog(prisma, {
      actorId: "anonymous",
      action: "CLIENT_TYPE_MISMATCH",
      targetId: "anonymous",
      targetType: "User",
      newValues: {
        expectedSurface: expected,
        clientType: context.clientType,
      },
      metadata: { context: "clientSurfaceGuard" },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
  }

  throw new BadRequestError(
    `This endpoint serves the ${expected} client only`,
    "CLIENT_TYPE_MISMATCH",
  );
}

// ─── Credential verification + session issuance ───

export async function verifyCredentials(
  email: string,
  password: string,
): Promise<Credential> {
  const user = await prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
    omit: { passwordHash: false },
  });

  if (!user) {
    // Spend the same bcrypt time as a real comparison and return the same
    // error, so an attacker cannot enumerate accounts by response or timing.
    await isPasswordMatched(password, "$2b$12$abcdefghijklmnopqrstuv");
    throw new UnauthorizedError("Invalid email or password");
  }

  // Lockout is an account state, not a password check: reject before spending
  // bcrypt cycles. The message matches the unknown-email path on purpose.
  await checkLockout(user.id);

  const isPasswordValid = await isPasswordMatched(password, user.passwordHash);

  if (!isPasswordValid) {
    await handleFailedLogin(user.id);
    throw new UnauthorizedError("Invalid email or password");
  }

  return user as unknown as Credential;
}

async function issueSession(
  identity: SessionIdentity,
  activeRole: UserRoles,
): Promise<IAuthResult> {
  const jwtPayload = buildJwtPayload({
    id: identity.id,
    email: identity.email,
    role: identity.role,
    activeRole,
  });

  const accessToken = issueAccessToken(jwtPayload);
  const { token: refreshToken } = await issueRefreshToken(
    jwtPayload,
    identity.id,
  );

  return {
    id: identity.id,
    email: identity.email,
    role: identity.role,
    accessToken,
    refreshToken,
  };
}

/**
 * Account-state checks + token issuance, run only after a surface has confirmed
 * both the password and the role it requires.
 */
async function completeLogin(
  credential: Credential,
  activeRole: UserRoles,
): Promise<IAuthResult> {
  const user = await UserRepository.findUserByIdIncludingDeleted(credential.id);

  if (!user) {
    throw new UnauthorizedError("Invalid email or password");
  }

  if (user.deletedAt) {
    const deletedAt = new Date(user.deletedAt);
    const withinGrace =
      Date.now() - deletedAt.getTime() < OWNER_RESTORE_WINDOW_MS;
    if (withinGrace) {
      throw new UnauthorizedError("ACCOUNT_DELETED");
    }
    throw new UnauthorizedError("Invalid email or password");
  }

  if (user.suspendedAt) {
    throw new UnauthorizedError("ACCOUNT_SUSPENDED");
  }

  if (!user.role.includes(activeRole)) {
    throw new UnauthorizedError("Invalid account role");
  }

  await checkLockout(credential.id);
  await resetLoginAttempts(credential.id);

  return issueSession(user, activeRole);
}

// ─── Verification OTPs + immediate registration ───

async function emitVerificationOtp(
  tx: PrismaTransaction,
  email: string,
  name: string,
  otp: string,
): Promise<void> {
  await emitDomainEvent(tx, {
    eventType: AuthDomainEventTypes.EMAIL_VERIFICATION_OTP_SENT,
    aggregateId: uuidv5(email, DNS_NAMESPACE),
    payload: { name, email, otp },
  });
}

async function issueVerificationOtp(
  email: string,
  name: string,
): Promise<string> {
  await checkOtpRestrictions(email, OtpPurpose.EMAIL_VERIFICATION);
  await trackOtpRequests(email, OtpPurpose.EMAIL_VERIFICATION);

  const otp = generateOtp();
  await redis.setex(
    otpKeys.otp(email, OtpPurpose.EMAIL_VERIFICATION),
    OTP_TTL_SECONDS,
    hmacSha256Hex(otp, config.internal_service_secret!),
  );

  return otp;
}

/**
 * Customer/seller sign-up creates the account immediately with
 * `emailVerifiedAt = null`, then sends the verification OTP. The account is
 * usable for browsing, cart and addresses while unverified.
 */
async function registerSelfService(
  input: IRegisterSelfServiceInput,
): Promise<IAuthResult> {
  if (!input.acceptTerms) {
    throw new BadRequestError(
      "You must accept the Terms and Conditions to register",
      "acceptTerms",
    );
  }

  assertValidRoleCombination(input.role);

  const email = normalizeEmail(input.email);
  const name = input.name.trim();

  if (await UserRepository.existsByEmailIncludingDeleted(email)) {
    throw new ConflictError(
      "An account with this email address already exists",
      "email",
    );
  }

  const passwordHash = await hashPassword(
    input.password,
    config.bcrypt_salt_round,
  );
  const otp = await issueVerificationOtp(email, name);
  const id = crypto.randomUUID();

  try {
    await provisionAccount({
      id,
      email,
      password: passwordHash,
      name,
      role: input.role,
      actorId: "system",
      termsAcceptedAt: new Date(),
      emailVerifiedAt: null,
      marketingConsentAt: input.marketingOptIn ? new Date() : null,
      onProvisioned: (tx) => emitVerificationOtp(tx, email, name, otp),
    });
  } catch (error) {
    // The account write rolled back; do not leave an OTP that can verify an
    // account which does not exist.
    await redis.del(otpKeys.otp(email, OtpPurpose.EMAIL_VERIFICATION));
    throw error;
  }

  const user = await UserRepository.findUserById(id);
  if (!user) {
    throw new InternalServerError("User registration failed. Please try again.");
  }

  return issueSession(user, input.activeRole);
}

async function resendEmailVerification(userId: string): Promise<void> {
  const user = await UserRepository.findUserById(userId);
  if (!user) {
    throw new NotFoundError("User not found", "id");
  }
  if (user.suspendedAt) {
    throw new UnauthorizedError("ACCOUNT_SUSPENDED");
  }
  if (user.emailVerifiedAt) {
    throw new BadRequestError("This email address is already verified");
  }

  const otp = await issueVerificationOtp(user.email, user.name);

  await prisma.$transaction(async (tx) => {
    await emitVerificationOtp(tx, user.email, user.name, otp);
  });
  triggerOutbox();
}

async function verifyEmail(
  userId: string,
  otp: string,
): Promise<ReturnType<typeof UserRepository.findUserById>> {
  const user = await UserRepository.findUserByIdIncludingDeleted(userId);
  if (!user || user.deletedAt) {
    throw new UnauthorizedError("Invalid account");
  }
  if (user.suspendedAt) {
    throw new UnauthorizedError("ACCOUNT_SUSPENDED");
  }
  if (user.emailVerifiedAt) {
    return UserRepository.findUserById(userId);
  }

  await verifyOtp(user.email, otp, OtpPurpose.EMAIL_VERIFICATION);

  await prisma.$transaction(async (tx) => {
    await UserRepository.updateEmailVerifiedAt(userId, tx);
    await writeAuditLog(tx, {
      actorId: userId,
      action: "USER_EMAIL_VERIFIED",
      targetId: userId,
      targetType: "User",
    });
  });

  return UserRepository.findUserById(userId);
}

// ─── Refresh token / logout ───

const refreshToken = async (token: string): Promise<ITokenRefreshResult> => {
  // 1. Verify signature/expiry first — an invalid signature or expired JWT
  //    rejects immediately, with no Redis call needed
  const decodedToken = verifyToken(
    token,
    config.jwt.refresh_token_secret,
    "refresh",
  );

  const credentialId = decodedToken.id;
  const familyId = decodedToken.familyId;
  const activeRole = decodedToken.activeRole;

  if (!familyId || !activeRole) {
    throw new UnauthorizedError("Invalid refresh token");
  }

  // The account can change between issue and refresh: it may be soft-deleted,
  // suspended, or lose the role this session was minted for. Re-read the
  // current record and refuse to extend a session that is no longer valid.
  const user = await UserRepository.findUserByIdIncludingDeleted(credentialId);

  if (!user || user.deletedAt) {
    await revokeAllRefreshTokens(credentialId);
    throw new UnauthorizedError("Invalid refresh token");
  }

  if (user.suspendedAt) {
    await revokeAllRefreshTokens(credentialId);
    throw new UnauthorizedError("ACCOUNT_SUSPENDED");
  }

  if (!user.role.includes(activeRole)) {
    await revokeTokenFamily(credentialId, familyId);
    throw new UnauthorizedError("Invalid refresh token");
  }

  // 2. Fetch the stored family record — null means expired (past TTL) or
  //    already revoked
  const stored = await findRefreshTokenState(credentialId, familyId);
  if (!stored) {
    throw new UnauthorizedError("Invalid refresh token");
  }

  const presentedHash = hashRefreshToken(token);

  // 3. Hash-compare the presented token against the current one. A mismatch is
  //    normally reuse of an already-rotated token — but a client may have raced
  //    two refreshes, so the immediately previous token is accepted for a short
  //    grace window and answered with a retryable 409 (no revocation, and no
  //    new tokens are issued).
  if (presentedHash !== stored.tokenHash) {
    if (
      stored.previousTokenHash === presentedHash &&
      typeof stored.previousRotatedAt === "number" &&
      Date.now() - stored.previousRotatedAt <= REFRESH_REUSE_GRACE_MS
    ) {
      throw new ConflictError(
        "This session was just refreshed. Retry with the latest refresh token.",
      );
    }

    await revokeTokenFamily(credentialId, familyId);
    logger.warn(
      `[RTR] Token reuse detected — revoked family ${familyId} for credential ${credentialId}`,
    );
    throw new UnauthorizedError("Refresh token has been revoked");
  }

  // 4. Rotate atomically (Lua compare-hash-then-overwrite) so two concurrent
  //    refresh attempts on the same family cannot race. The TTL is capped by
  //    the family's absolute lifetime, so rotation never extends a session.
  const jwtPayload = buildJwtPayload({
    id: credentialId,
    email: user.email,
    role: user.role,
    activeRole,
  });

  const rotated = await rotateRefreshToken(
    credentialId,
    familyId,
    stored.tokenHash,
    jwtPayload,
    stored.familyCreatedAt,
  );

  if (!rotated) {
    // Another request may have rotated the family between our read and the
    // atomic write. Re-read: if the token we presented is now the previous one
    // inside the grace window, this is the retryable race — answer 409 without
    // revoking. Anything else is genuine reuse or an expired session.
    const after = await findRefreshTokenState(credentialId, familyId);
    if (
      after &&
      after.previousTokenHash === presentedHash &&
      typeof after.previousRotatedAt === "number" &&
      Date.now() - after.previousRotatedAt <= REFRESH_REUSE_GRACE_MS
    ) {
      throw new ConflictError(
        "This session was just refreshed. Retry with the latest refresh token.",
      );
    }

    if (after) {
      await revokeTokenFamily(credentialId, familyId);
    }
    logger.warn(
      `[RTR] Token reuse detected — revoked family ${familyId} for credential ${credentialId}`,
    );
    throw new UnauthorizedError("Refresh token has been revoked");
  }

  const accessToken = issueAccessToken(jwtPayload);

  return {
    accessToken,
    refreshToken: rotated.token,
    role: decodedToken.role,
  };
};

const logout = async (token: string): Promise<void> => {
  await revokeRefreshToken(token);
};

// ─── Password reset ───

function resolveResetPage(clientType: string | undefined): string {
  if (!clientType) {
    return RESET_PAGE_BY_SURFACE["customer-web"];
  }

  const page = RESET_PAGE_BY_SURFACE[clientType as TClientSurface];
  if (!page) {
    throw new BadRequestError("Invalid or unrecognized X-Client-Type");
  }

  return page;
}

const requestPasswordReset = async (
  email: string,
  clientType: string | undefined,
): Promise<void> => {
  const user = await UserRepository.findUserByEmail(normalizeEmail(email));

  if (!user) {
    // Keep timing similar and never reveal whether an account exists.
    await isPasswordMatched("dummy", "$2b$12$dummyhashdummyhashdummyhash");
    return;
  }

  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSha256Hex(token);

  const tokenKey = identityKeys.passwordResetToken(tokenHash);
  const userKey = identityKeys.passwordResetUser(user.id);

  // Replacing any previous hash invalidates older reset links.
  await redis.set(userKey, tokenHash, "EX", PASSWORD_RESET_TOKEN_TTL_SECONDS);
  await redis.set(tokenKey, user.id, "EX", PASSWORD_RESET_TOKEN_TTL_SECONDS);

  const resetUiLink = `${resolveResetPage(clientType)}?resetToken=${token}`;

  await prisma.$transaction(async (tx) => {
    await emitDomainEvent(tx, {
      eventType: AuthDomainEventTypes.PASSWORD_RESET_REQUESTED,
      aggregateId: user.id,
      payload: { email: user.email, resetUiLink },
    });
  });
  triggerOutbox();
};

const verifyPasswordReset = async (payload: {
  resetToken: string;
  newPassword: string;
}): Promise<void> => {
  const { resetToken, newPassword } = payload;

  const tokenHash = hashSha256Hex(resetToken);
  const tokenKey = identityKeys.passwordResetToken(tokenHash);

  const userId = await redis.getdel(tokenKey);
  if (!userId) {
    throw new BadRequestError("Invalid or expired reset token");
  }

  const userKey = identityKeys.passwordResetUser(userId);
  const storedHash = await redis.get(userKey);
  if (storedHash !== tokenHash) {
    throw new BadRequestError("Invalid or expired reset token");
  }

  const existingUser = await UserRepository.findUserByIdIncludingDeleted(userId);
  if (!existingUser || existingUser.deletedAt) {
    throw new BadRequestError("Invalid or expired reset token");
  }

  const hashedPassword = await hashPassword(
    newPassword,
    config.bcrypt_salt_round,
  );

  await prisma.$transaction(async (tx) => {
    await UserRepository.updatePasswordAndVerifyEmail(
      userId,
      hashedPassword,
      tx,
    );
    await writeAuditLog(tx, {
      actorId: userId,
      action: "PASSWORD_RESET",
      targetId: userId,
      targetType: "User",
    });
  });

  await revokeAllRefreshTokens(userId);
  await redis.del(userKey);
};

const requestAccountRestore = async (email: string): Promise<void> => {
  const u = await UserRepository.findUserByEmailIncludingDeleted(
    normalizeEmail(email),
  );
  if (!u?.deletedAt || u.deletedBy !== "SELF") return;

  const deletedAt = new Date(u.deletedAt);
  if (Date.now() - deletedAt.getTime() > OWNER_RESTORE_WINDOW_MS) {
    return;
  }

  const otp = generateOtp();
  const hashed = hmacSha256Hex(otp, config.internal_service_secret!);

  const key = identityKeys.accountRestore(u.id);
  await redis.set(key, hashed, "EX", RESTORE_OTP_TTL_SECONDS);

  await prisma.$transaction(async (tx) => {
    await emitDomainEvent(tx, {
      eventType: AuthDomainEventTypes.ACCOUNT_RESTORE_REQUESTED,
      aggregateId: u.id,
      payload: { email: u.email, otp },
    });
  });
  triggerOutbox();
};

const verifyAccountRestore = async (
  email: string,
  otp: string,
): Promise<void> => {
  const user = await UserRepository.findUserByEmailIncludingDeleted(
    normalizeEmail(email),
  );
  if (!user?.deletedAt || user.deletedBy !== "SELF") {
    throw new BadRequestError("Invalid or expired restore request");
  }

  const deletedAt = new Date(user.deletedAt);
  if (Date.now() - deletedAt.getTime() > OWNER_RESTORE_WINDOW_MS) {
    throw new BadRequestError("Invalid or expired restore request");
  }

  const key = identityKeys.accountRestore(user.id);
  const stored = await redis.get(key);
  if (!stored) {
    throw new BadRequestError("Invalid or expired restore request");
  }

  const hashed = hmacSha256Hex(otp, config.internal_service_secret!);

  if (!safeEqualHex(hashed, stored)) {
    throw new BadRequestError("Invalid OTP");
  }

  await redis.del(key);

  await UserService.restoreUser(user.id, user.id, false);
};

export const AuthService = {
  requestAccountRestore,
  verifyAccountRestore,
  assertClientSurface,
  verifyCredentials,
  completeLogin,
  registerSelfService,
  resendEmailVerification,
  verifyEmail,
  refreshToken,
  logout,
  requestPasswordReset,
  verifyPasswordReset,
};
