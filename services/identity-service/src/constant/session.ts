/**
 * Session token lifetimes. Defined once so cookie max-age and the Redis
 * refresh-token TTL can never drift apart.
 */
export const ACCESS_TOKEN_MAX_AGE_MS = 60 * 60 * 1000; // 1 hour
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const REFRESH_TOKEN_MAX_AGE_MS = REFRESH_TOKEN_TTL_SECONDS * 1000;
export const PASSWORD_RESET_TOKEN_TTL_SECONDS = 30 * 60; // 30 minutes

/**
 * Absolute lifetime of a refresh-token family, counted from the first token of
 * the session. Rotation may shorten the remaining TTL but can never extend the
 * session past this point.
 */
export const ABSOLUTE_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

/**
 * After rotation, the previous token hash is kept for this long so a client
 * that raced two refreshes gets a retryable 409 instead of having its whole
 * family revoked. Past this window, seeing the old token again is treated as
 * reuse.
 */
export const REFRESH_REUSE_GRACE_MS = 10 * 1000; // 10 seconds
