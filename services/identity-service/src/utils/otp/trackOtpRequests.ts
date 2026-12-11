import { BadRequestError } from "@nexus/errors";
import {
  OtpPurpose,
  OTP_COOLDOWN_SECONDS,
  OTP_REQUEST_LIMIT,
  OTP_REQUEST_WINDOW_SECONDS,
  OTP_SPAM_BLOCK_SECONDS,
  type TOtpPurpose,
} from "../../constant/otp.js";
import { redis } from "../../lib/redis.js";
import { otpKeys } from "./otpKeys.js";

const trackOtpRequests = async (
  email: string,
  purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
): Promise<boolean> => {
  const otpRequestCountKey = otpKeys.requestCount(email, purpose);
  const otpSpamBlockKey = otpKeys.spamBlock(email, purpose);
  const otpCooldownKey = otpKeys.cooldown(email, purpose);

  const isSpamBlocked = await redis.get(otpSpamBlockKey);
  if (isSpamBlocked) {
    throw new BadRequestError(
      `Too many OTP requests. Please try again after ${OTP_SPAM_BLOCK_SECONDS / 60} minutes.`,
    );
  }

  const currentCount = await redis.get(otpRequestCountKey);
  const otpRequests = parseInt(currentCount || "0") + 1;

  if (otpRequests > OTP_REQUEST_LIMIT) {
    await redis.set(otpSpamBlockKey, "blocked", "EX", OTP_SPAM_BLOCK_SECONDS);
    throw new BadRequestError(
      `Too many OTP requests. Please try again after ${OTP_SPAM_BLOCK_SECONDS / 60} minutes.`,
    );
  }

  await Promise.all([
    redis.set(
      otpRequestCountKey,
      otpRequests.toString(),
      "EX",
      OTP_REQUEST_WINDOW_SECONDS,
    ),
    redis.set(otpCooldownKey, "active", "EX", OTP_COOLDOWN_SECONDS),
  ]);

  return true;
};

export default trackOtpRequests;
