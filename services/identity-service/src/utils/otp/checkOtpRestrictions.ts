import { BadRequestError } from "@nexus/errors";
import {
  OtpPurpose,
  OTP_BLOCK_SECONDS,
  OTP_SPAM_BLOCK_SECONDS,
  OTP_COOLDOWN_SECONDS,
  type TOtpPurpose,
} from "../../constant/otp.js";
import { redis } from "../../lib/redis.js";
import { otpKeys } from "./otpKeys.js";

const checkOtpRestrictions = async (
  email: string,
  purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
): Promise<boolean> => {
  const isBlocked = await redis.get(otpKeys.block(email, purpose));
  if (isBlocked) {
    throw new BadRequestError(
      `Account temporarily blocked due to multiple failed OTP attempts. Please try again after ${OTP_BLOCK_SECONDS / 60} minutes.`,
      "OTP_BLOCKED",
    );
  }

  const isSpamBlocked = await redis.get(otpKeys.spamBlock(email, purpose));
  if (isSpamBlocked) {
    throw new BadRequestError(
      `Too many OTP requests. Please try again after ${OTP_SPAM_BLOCK_SECONDS / 60} minutes.`,
      "OTP_SPAM_BLOCKED",
    );
  }

  const isInCooldown = await redis.get(otpKeys.cooldown(email, purpose));
  if (isInCooldown) {
    throw new BadRequestError(
      `Please wait ${OTP_COOLDOWN_SECONDS / 60} minute before requesting a new OTP.`,
      "OTP_COOLDOWN",
    );
  }

  return true;
};

export default checkOtpRestrictions;
