import { OtpPurpose, type TOtpPurpose } from "../../constant/otp.js";
import { normalizeEmail } from "../email.js";

/**
 * Single source of truth for OTP Redis keys. Every helper must agree on the
 * exact key, so they are built here instead of being pasted into each file.
 */
const scoped = (email: string, purpose: TOtpPurpose): string =>
  `${normalizeEmail(email)}:${purpose}`;

export const otpKeys = {
  otp: (email: string, purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION) =>
    `identity:otp:${purpose}:${normalizeEmail(email)}`,

  block: (
    email: string,
    purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
  ) => `identity:otp_block:${scoped(email, purpose)}`,

  spamBlock: (
    email: string,
    purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
  ) => `identity:otp_spam_block:${scoped(email, purpose)}`,

  cooldown: (
    email: string,
    purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
  ) => `identity:otp_cooldown:${scoped(email, purpose)}`,

  requestCount: (
    email: string,
    purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
  ) => `identity:otp_request_count:${scoped(email, purpose)}`,

  attempts: (
    email: string,
    purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
  ) => `identity:otp_attempts:${scoped(email, purpose)}`,
};
