/**
 * Account deletion / restore policy, shared by login, restore requests and
 * user-service's restore guard.
 */
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Owner-initiated restore window after self-deletion. */
export const OWNER_RESTORE_DAYS = 30;
/** Admin-initiated restore window (admin deletes are never owner-restorable). */
export const ADMIN_RESTORE_DAYS = 60;

export const OWNER_RESTORE_WINDOW_MS = OWNER_RESTORE_DAYS * DAY_MS;
export const ADMIN_RESTORE_WINDOW_MS = ADMIN_RESTORE_DAYS * DAY_MS;

/** Restore OTP lifetime. */
export const RESTORE_OTP_TTL_SECONDS = 10 * 60;
