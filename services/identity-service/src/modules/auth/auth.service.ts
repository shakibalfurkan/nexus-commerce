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
import { PASSWORD_RESET_TOKEN_TTL_SECONDS } from "../../constant/session.js";
import { otpKeys } from "../../utils/otp/otpKeys.js";
import {
  hashSha256Hex,
  hmacSha256Hex,
  safeEqualHex,
} from "@nexus/service-kit";
import { identityKeys } from "../../utils/identityKeys.js";
import type { PrismaTransaction } from "../../types/database.types.js";
import { emitDomainEvent } from "@nexus/kafka";
import { normalizeEmail } from "../../utils/email.js";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { AuthDomainEventTypes } from "@nexus/event-contracts";
import { revokeAllRefreshTokens } from "../../repositories/refreshToken.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import * as UserRepository from "../../repositories/user.js";
import { provisionAccount } from "../users/provisionAccount.js";
import { assertValidRoleCombination } from "../users/userRoles.js";
import { UserService } from "../users/user.service.js";
import type { TClientSurface } from "../../config/clientSurfaces.js";
import { requireClientSurface } from "../../utils/clientSurface.js";
import {
  completeLogin,
  issueSession,
  logout,
  refreshToken,
  verifyCredentials,
} from "./session.service.js";
import type {
  IAuthResult,
  IRegisterSelfServiceInput,
  IRequestContext,
} from "./auth.interface.js";

export { verifyCredentials } from "./session.service.js";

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

/** Surface → reset page, resolved from the shared surface map. */
function resolveResetPage(clientType: string | undefined): string {
  return `${requireClientSurface(clientType).clientUrl}/reset-password`;
}

// ─── Client surface guard (tamper detection) ───

/**
 * Each register/login route attaches the surface it serves from the route
 * itself. The check remains as a wiring guard; a client-supplied
 * `X-Client-Type` can never influence it.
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

  return issueSession(user, input.activeRole, input.surface);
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

// ─── Password reset ───

const requestPasswordReset = async (
  email: string,
  clientType: string | undefined,
): Promise<void> => {
  const resetPage = resolveResetPage(clientType);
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

  const resetUiLink = `${resetPage}?resetToken=${token}`;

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
