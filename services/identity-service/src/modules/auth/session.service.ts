import { prisma } from "../../lib/prisma.js";
import config from "../../config/index.js";
import { ConflictError, UnauthorizedError } from "@nexus/errors";
import logger from "../../utils/logger.js";
import { isPasswordMatched } from "../../utils/passwordHandler.js";
import { OWNER_RESTORE_WINDOW_MS } from "../../constant/accountRestore.js";
import { REFRESH_REUSE_GRACE_MS } from "../../constant/session.js";
import { verifyToken } from "@nexus/service-kit";
import { UserRoles } from "../../generated/prisma/enums.js";
import type { User as Credential } from "../../generated/prisma/client.js";
import { normalizeEmail } from "../../utils/email.js";
import { buildJwtPayload } from "../../utils/token/buildJwtPayload.js";
import { issueAccessToken } from "../../utils/token/issueToken.js";
import {
  findRefreshTokenState,
  hashRefreshToken,
  issueRefreshToken,
  revokeRefreshToken,
  revokeTokenFamily,
  rotateRefreshToken,
  revokeAllRefreshTokens,
} from "../../repositories/refreshToken.js";
import * as UserRepository from "../../repositories/user.js";
import {
  checkLockout,
  handleFailedLogin,
  resetLoginAttempts,
} from "../../utils/handleLogin.js";
import type {
  IAuthResult,
  ITokenRefreshResult,
} from "./auth.interface.js";
import type { TClientSurface } from "../../config/clientSurfaces.js";

/**
 * Credential verification and session lifecycle: login completion, token
 * issuance, refresh rotation and logout. Registration/password-reset/OTP
 * flows live in `auth.service`.
 */

type SessionIdentity = Pick<Credential, "id" | "email" | "role">;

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

export async function issueSession(
  identity: SessionIdentity,
  activeRole: UserRoles,
  surface: TClientSurface,
): Promise<IAuthResult> {
  const jwtPayload = buildJwtPayload({
    id: identity.id,
    email: identity.email,
    role: identity.role,
    activeRole,
    surface,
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
export async function completeLogin(
  credential: Credential,
  activeRole: UserRoles,
  surface: TClientSurface,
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

  return issueSession(user, activeRole, surface);
}

// ─── Refresh token / logout ───

export const refreshToken = async (
  token: string,
  surface: TClientSurface,
): Promise<ITokenRefreshResult> => {
  // 1. Verify signature/expiry first — an invalid signature or expired JWT
  //    rejects immediately, with no Redis call needed
  const decodedToken = verifyToken(
    token,
    config.jwt.refresh_token_secret,
    "refresh",
    { issuer: config.jwt.issuer, audience: surface },
  );

  const credentialId = decodedToken.id;
  const familyId = decodedToken.familyId;
  const activeRole = decodedToken.activeRole;

  if (!familyId || !activeRole) {
    throw new UnauthorizedError("Invalid refresh token");
  }

  // The route owns the surface. A refresh token minted for another app is
  // rejected before any user lookup or rotation, so it cannot be exchanged
  // on the wrong surface.
  if (decodedToken.surface !== surface) {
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

  if (stored.surface !== surface) {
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
    surface,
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

export const logout = async (
  token: string | undefined,
  surface?: TClientSurface,
): Promise<void> => {
  await revokeRefreshToken(token, surface);
};

