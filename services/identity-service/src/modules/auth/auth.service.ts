import crypto from "crypto";
import { prisma } from "../../lib/prisma.js";
import { v5 as uuidv5 } from "uuid";
import config from "../../config/index.js";
import {
  BadRequestError,
  ConflictError,
  InternalServerError,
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
import {
  OWNER_RESTORE_WINDOW_MS,
  RESTORE_OTP_TTL_SECONDS,
} from "../../constant/accountRestore.js";
import { PASSWORD_RESET_TOKEN_TTL_SECONDS } from "../../constant/session.js";
import { REFRESH_REUSE_GRACE_MS } from "../../constant/session.js";
import { otpKeys } from "../../utils/otp/otpKeys.js";
import { hashSha256Hex, hmacSha256Hex, safeEqualHex } from "../../utils/crypto.js";
import { identityKeys } from "../../utils/identityKeys.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import type { User as Credential } from "../../generated/prisma/client.js";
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
import { isAdminRole } from "../users/userRoles.js";
import { UserService } from "../users/user.service.js";
import { SellerService } from "../seller/seller.service.js";
import { AdminService } from "../admin/admin.service.js";
import {
  checkLockout,
  handleFailedLogin,
  resetLoginAttempts,
} from "../../utils/handleLogin.js";
import type {
  IAuthResult,
  ICachedRegistration,
  ICompleteRegistrationInput,
  IRequestContext,
  IStartRegistrationInput,
  ITokenRefreshResult,
  TClientSurface,
  TRegisterableRole,
} from "./auth.interface.js";

/**
 * Shared auth logic — everything a login surface or role registration needs and
 * nothing role-specific:
 *
 *  - credential verification (exactly one password check per login)
 *  - session issuance / refresh / logout
 *  - password reset
 *  - the OTP-backed registration core, reused by `customer/` and `seller/`
 *
 * Role modules own only their schemas, routes and role gate.
 */

// ─── Constants ───

const DNS_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const REGISTRATION_TTL_SECONDS = 35 * 60;

/** Surface → reset page. A data map, not a chain of `if (clientType === …)`. */
const RESET_PAGE_BY_SURFACE: Record<TClientSurface, string> = {
  "customer-web": `${config.customer_client_url}/reset-password`,
  "seller-web": `${config.seller_client_url}/reset-password`,
  "admin-web": `${config.admin_client_url}/reset-password`,
};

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
      targetType: "Credential",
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
  checkLockout(user);

  const isPasswordValid = await isPasswordMatched(password, user.passwordHash);

  if (!isPasswordValid) {
    await handleFailedLogin(user.id);
    throw new UnauthorizedError("Invalid email or password");
  }

  return user as unknown as Credential;
}

async function issueSession(
  credential: Credential,
  activeRole: UserRoles,
): Promise<IAuthResult> {
  const jwtPayload = buildJwtPayload({
    id: credential.id,
    email: credential.email,
    role: credential.role,
    activeRole,
  });

  const accessToken = issueAccessToken(jwtPayload);
  const { token: refreshToken } = await issueRefreshToken(
    jwtPayload,
    credential.id,
  );

  return {
    id: credential.id,
    email: credential.email,
    role: credential.role,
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

  if (user?.deletedAt) {
    const deletedAt = new Date(user.deletedAt);
    const withinGrace =
      Date.now() - deletedAt.getTime() < OWNER_RESTORE_WINDOW_MS;
    if (withinGrace) {
      throw new UnauthorizedError("ACCOUNT_DELETED");
    }
    throw new UnauthorizedError("Invalid email or password");
  }

// (dead account-state checks removed; derived from deletedAt)

  checkLockout(credential);
  await resetLoginAttempts(credential.id);

  return issueSession(credential, activeRole);
}

// ─── OTP-backed registration core (shared by customer/ and seller/) ───

async function emitOtpEmail(
  email: string,
  firstName: string,
  otp: string,
): Promise<void> {
  const aggregateId = uuidv5(email, DNS_NAMESPACE);

  await prisma.$transaction(async (tx) => {
    await emitDomainEvent(tx, {
      eventType: AuthDomainEventTypes.EMAIL_VERIFICATION_OTP_SENT,
      aggregateId,
      payload: { firstName, email, otp },
    });
  });
  triggerOutbox();
}

/**
 * Stage 1: validate the registration, cache it (hashed password) and email an
 * OTP. The account is NOT created here — nothing exists until the OTP is proven.
 */
async function startRegistration(
  input: IStartRegistrationInput,
): Promise<void> {
  const { role, email, password, firstName, profile } = input;

  const existing = await UserRepository.findUserByEmail(email);
  if (existing) {
    throw new BadRequestError("Email already in use", "email");
  }

  await checkOtpRestrictions(email, OtpPurpose.EMAIL_VERIFICATION);
  await trackOtpRequests(email, OtpPurpose.EMAIL_VERIFICATION);

  const hashedPassword = await hashPassword(password, config.bcrypt_salt_round);
  const otp = generateOtp();

  const registration: ICachedRegistration = {
    email,
    password: hashedPassword,
    firstName,
    profile,
  };

  await redis.setex(
    identityKeys.registration(role, email),
    REGISTRATION_TTL_SECONDS,
    JSON.stringify(registration),
  );
  await redis.setex(
    otpKeys.otp(email, OtpPurpose.EMAIL_VERIFICATION),
    OTP_TTL_SECONDS,
    hmacSha256Hex(otp, config.internal_service_secret!),
  );

  await emitOtpEmail(email, firstName, otp);
}

async function resendRegistrationOtp(
  email: string,
  role: TRegisterableRole,
): Promise<void> {
  const cached = await redis.get(identityKeys.registration(role, email));
  if (!cached) {
    throw new BadRequestError("Registration expired or not found");
  }

  const registration = JSON.parse(cached) as ICachedRegistration;

  await checkOtpRestrictions(email, OtpPurpose.EMAIL_VERIFICATION);
  await trackOtpRequests(email, OtpPurpose.EMAIL_VERIFICATION);

  const otp = generateOtp();
  await redis.setex(
    otpKeys.otp(email, OtpPurpose.EMAIL_VERIFICATION),
    OTP_TTL_SECONDS,
    hmacSha256Hex(otp, config.internal_service_secret!),
  );

  await emitOtpEmail(email, registration.firstName, otp);
}

/**
 * Stage 2: verify the OTP, create the credential and provision the owner's
 * account (user row + role profile + audit + outbox event) in one
 * transaction. A failed step rolls the whole transaction back so no
 * half-registered account can exist; the client can retry the whole flow.
 */
async function completeRegistration(
  input: ICompleteRegistrationInput,
): Promise<IAuthResult> {
  const { requestId, role, email, otp } = input;

  const cached = await redis.get(identityKeys.registration(role, email));
  if (!cached) {
    throw new BadRequestError("Registration expired or not found");
  }

  const registration = JSON.parse(cached) as ICachedRegistration;

  await verifyOtp(email, otp, OtpPurpose.EMAIL_VERIFICATION);

  const profile = registration.profile as {
    firstName: string;
    lastName: string;
    phone?: string;
    avatar?: string;
    dateOfBirth?: string;
    acceptTerms?: boolean;
    marketingOptIn?: boolean;
  };

  const id = crypto.randomUUID();

  const termsAcceptedAt =
    role === UserRoles.CUSTOMER && profile.acceptTerms
      ? new Date()
      : undefined;

  const marketingOptInAt =
    role === UserRoles.CUSTOMER && profile.marketingOptIn === true
      ? new Date()
      : undefined;

  const marketingOptInFlag =
    role === UserRoles.CUSTOMER && profile.marketingOptIn === true;

  await provisionAccount({
    id,
    email: registration.email,
    password: registration.password,
    role,
    actorId: "system",
    firstName: profile.firstName,
    lastName: profile.lastName,
    createRoleProfile: (tx) => {
      if (role === UserRoles.CUSTOMER) {
        return UserRepository.createCustomerProfile(
          id,
          profile.dateOfBirth,
          marketingOptInFlag,
          termsAcceptedAt,
          marketingOptInAt,
          tx,
        );
      }
      return Promise.resolve(undefined);
    },
  });
  const createdUser = await UserRepository.findUserById(id);
  if (!createdUser) {
    throw new InternalServerError("User registration failed. Please try again.");
  }

  await redis
    .del(identityKeys.registration(role, email))
    .catch((err: unknown) =>
      logger.error(
        `[redis] Failed to delete registration cache for ${email}`,
        err,
      ),
    );

  const typedUser = createdUser as unknown as Credential; // Prisma types omit passwordHash; session only needs id/email/role
  return issueSession(typedUser, role);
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

  // The account can change between issue and refresh: it may be soft-deleted
  // or lose the role this session was minted for. Re-read the current record
  // and refuse to extend a session that is no longer valid. New tokens are
  // rebuilt from the current roles so a removed role cannot survive a refresh.
  const user = await UserRepository.findUserByIdIncludingDeleted(credentialId);

  if (!user || user.deletedAt) {
    await revokeAllRefreshTokens(credentialId);
    throw new UnauthorizedError("Invalid refresh token");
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
  const user = await UserRepository.findUserByEmail(email);

  if (!user) {
    // Keep timing similar and never reveal whether an account exists.
    await isPasswordMatched("dummy", "$2b$12$abcdefghijklmnopqrstuv");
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
      payload: { email, resetUiLink },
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

  const hashedPassword = await hashPassword(
    newPassword,
    config.bcrypt_salt_round,
  );

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash: hashedPassword },
    });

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
  const u = await UserRepository.findUserByEmailIncludingDeleted(email);
  if (!u?.deletedAt) return;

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
      payload: { email, otp },
    });
  });
  triggerOutbox();
};

const verifyAccountRestore = async (
  email: string,
  otp: string,
): Promise<void> => {
  const raw = await prisma.user.findUnique({ where: { email } });
  const user = raw
    ? await UserRepository.findUserByIdIncludingDeleted(raw.id)
    : null;
  if (!user?.deletedAt) {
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

  await UserService.restoreUser(user.id, user.id);
};

export const AuthService = {
  requestAccountRestore,
  verifyAccountRestore,
  assertClientSurface,
  verifyCredentials,
  completeLogin,
  startRegistration,
  resendRegistrationOtp,
  completeRegistration,
  refreshToken,
  logout,
  requestPasswordReset,
  verifyPasswordReset,
};
