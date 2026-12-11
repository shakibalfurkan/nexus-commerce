import crypto from "crypto";
import { prisma } from "../../lib/prisma.js";
import { v5 as uuidv5 } from "uuid";
import config from "../../config/index.js";
import {
  BadRequestError,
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
import { OtpPurpose } from "../../constant/otp.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import type { User as Credential } from "../../generated/prisma/client.js";
import { emitDomainEvent } from "@nexus/kafka";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { AuthDomainEventTypes } from "@nexus/event-contracts";
import { buildJwtPayload } from "../../utils/token/buildJwtPayload.js";
import { issueAccessToken } from "../../utils/token/issueToken.js";
import { generateToken } from "../../utils/token/generateToken.js";
import verifyToken from "../../utils/token/verifyToken.js";
import {
  findActiveTokenHash,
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
const OTP_TTL_SECONDS = 5 * 60;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

/** Surface → reset page. A data map, not a chain of `if (clientType === …)`. */
const RESET_PAGE_BY_SURFACE: Record<TClientSurface, string> = {
  "customer-web": `${config.customer_client_url}/reset-password`,
  "seller-web": `${config.seller_client_url}/reset-password`,
  "admin-web": `${config.admin_client_url}/reset-password`,
};

function isAdminRole(role: UserRoles): boolean {
  return role === UserRoles.ADMIN || role === UserRoles.SUPER_ADMIN;
}

function registrationKey(role: TRegisterableRole, email: string): string {
  return `identity:reg:${role}:${email}`;
}

function registrationOtpKey(email: string): string {
  return `identity:otp:${OtpPurpose.EMAIL_VERIFICATION}:${email}`;
}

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
    where: { email },
    omit: { passwordHash: false },
  });

  if (!user) {
    await isPasswordMatched(password, "$2b$12$abcdefghijklmnopqrstuv");
    throw new UnauthorizedError("Invalid email or password");
  }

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
    const graceMs = 30 * 24 * 60 * 60 * 1000;
    const deletedAt = new Date(user.deletedAt);
    const withinGrace = Date.now() - deletedAt.getTime() < graceMs;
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
    registrationKey(role, email),
    REGISTRATION_TTL_SECONDS,
    JSON.stringify(registration),
  );
  await redis.setex(registrationOtpKey(email), OTP_TTL_SECONDS, otp);

  await emitOtpEmail(email, firstName, otp);
}

async function resendRegistrationOtp(
  email: string,
  role: TRegisterableRole,
): Promise<void> {
  const cached = await redis.get(registrationKey(role, email));
  if (!cached) {
    throw new BadRequestError("Registration expired or not found");
  }

  const registration = JSON.parse(cached) as ICachedRegistration;

  await checkOtpRestrictions(email, OtpPurpose.EMAIL_VERIFICATION);
  await trackOtpRequests(email, OtpPurpose.EMAIL_VERIFICATION);

  const otp = generateOtp();
  await redis.setex(registrationOtpKey(email), OTP_TTL_SECONDS, otp);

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

  const cached = await redis.get(registrationKey(role, email));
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
    .del(registrationKey(role, email))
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

  // 2. Fetch the stored hash — null means expired (past TTL) or already revoked
  const storedTokenHash = await findActiveTokenHash(credentialId, familyId);
  if (!storedTokenHash) {
    throw new UnauthorizedError("Invalid refresh token");
  }

  // 3. Hash-compare the presented token against the stored hash:
  //    mismatch = reuse of an already-rotated token → revoke the whole family
  if (hashRefreshToken(token) !== storedTokenHash) {
    await revokeTokenFamily(credentialId, familyId);
    logger.warn(
      `[RTR] Token reuse detected — revoked family ${familyId} for credential ${credentialId}`,
    );
    throw new UnauthorizedError("Refresh token has been revoked");
  }

  // 4. Rotate atomically (Lua compare-hash-then-overwrite) so two concurrent
  //    refresh attempts on the same family cannot race — the loser is reuse
  const jwtPayload = buildJwtPayload({
    id: credentialId,
    email: decodedToken.email,
    role: decodedToken.role,
    activeRole,
  });

  const rotated = await rotateRefreshToken(
    credentialId,
    familyId,
    storedTokenHash,
    jwtPayload,
  );

  if (!rotated) {
    await revokeTokenFamily(credentialId, familyId);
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
  const tokenHash = crypto
    .createHash("sha256")
    .update(token)
    .digest("hex");

  const tokenKey = `identity:pwreset:${tokenHash}`;
  const userKey = `identity:pwreset:user:${user.id}`;

  // Replacing any previous hash invalidates older reset links.
  await redis.set(userKey, tokenHash, "EX", 30 * 60);
  await redis.set(tokenKey, user.id, "EX", 30 * 60);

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

  const tokenHash = crypto
    .createHash("sha256")
    .update(resetToken)
    .digest("hex");

  const tokenKey = `identity:pwreset:${tokenHash}`;

  const userId = await redis.getdel(tokenKey);
  if (!userId) {
    throw new BadRequestError("Invalid or expired reset token");
  }

  const userKey = `identity:pwreset:user:${userId}`;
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

  const graceMs = 30 * 24 * 60 * 60 * 1000;
  const deletedAt = new Date(u.deletedAt);
  if (Date.now() - deletedAt.getTime() > graceMs) {
    return;
  }

  const otp = generateOtp();
  const hashed = crypto
    .createHmac("sha256", config.internal_service_secret!)
    .update(otp)
    .digest("hex");

  const key = `identity:restore:${u.id}`;
  await redis.set(key, hashed, "EX", 600);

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

  const key = `identity:restore:${user.id}`;
  const stored = await redis.get(key);
  if (!stored) {
    throw new BadRequestError("Invalid or expired restore request");
  }

  const hashed = crypto
    .createHmac("sha256", config.internal_service_secret!)
    .update(otp)
    .digest("hex");

  const a = Buffer.from(hashed, "hex");
  const b = Buffer.from(stored, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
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
