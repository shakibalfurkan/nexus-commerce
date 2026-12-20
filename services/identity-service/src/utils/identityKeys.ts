import type { UserRoles } from "../generated/prisma/enums.js";

/**
 * Redis key builders for identity-service. Every key follows the
 * `<service>:<purpose>:<id>` convention and is constructed here, so producers
 * and consumers of a key can never drift apart.
 */
export const identityKeys = {
  /** Password-reset token hash → owning user id. */
  passwordResetToken: (tokenHash: string): string =>
    `identity:pwreset:${tokenHash}`,

  /** Current password-reset token hash for a user (one active link). */
  passwordResetUser: (userId: string): string =>
    `identity:pwreset:user:${userId}`,

  /** Pending account-restore OTP hash for a user. */
  accountRestore: (userId: string): string => `identity:restore:${userId}`,

  /** Failed-login counter for an account. */
  loginFailures: (userId: string): string =>
    `identity:login_failures:${userId}`,

  /** Active login lock for an account. */
  loginLock: (userId: string): string => `identity:login_lock:${userId}`,

  /** One refresh-token family for a credential. */
  refreshToken: (credentialId: string, familyId: string): string =>
    `identity:refresh:${credentialId}:${familyId}`,

  /** Match pattern for every refresh-token family of a credential. */
  refreshTokenFamilyPattern: (credentialId: string): string =>
    `identity:refresh:${credentialId}:*`,
};

/** Kept for callers that need a role-scoped key; registration caches are gone. */
export type TIdentityRole = UserRoles;
