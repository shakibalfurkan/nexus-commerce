/**
 * OTP purposes + timing/attempt policy for identity-service.
 * Keys themselves live in `utils/otp/otpKeys.ts`.
 */
export const OtpPurpose = {
  EMAIL_VERIFICATION: "EMAIL_VERIFICATION",
} as const;

export type TOtpPurpose = (typeof OtpPurpose)[keyof typeof OtpPurpose];

/** How long an issued OTP stays valid. */
export const OTP_TTL_SECONDS = 5 * 60;

/** Requests allowed per window before the address is spam-blocked. */
export const OTP_REQUEST_LIMIT = 3;
export const OTP_REQUEST_WINDOW_SECONDS = 30 * 60;

/** Minimum gap between OTP requests. */
export const OTP_COOLDOWN_SECONDS = 60;

/** Spam block applied after exceeding the request limit. */
export const OTP_SPAM_BLOCK_SECONDS = 60 * 60;

/** Failed verification attempts allowed before the address is blocked. */
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_BLOCK_SECONDS = 30 * 60;
