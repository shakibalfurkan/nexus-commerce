import { BadRequestError } from "@nexus/errors";
import config from "../../config/index.js";
import { hmacSha256Hex, safeEqualHex } from "@nexus/service-kit";
import {
  OtpPurpose,
  OTP_BLOCK_SECONDS,
  OTP_MAX_ATTEMPTS,
  type TOtpPurpose,
} from "../../constant/otp.js";
import { redis } from "../../lib/redis.js";
import { otpKeys } from "./otpKeys.js";

const verifyOtp = async (
  email: string,
  otp: string,
  purpose: TOtpPurpose = OtpPurpose.EMAIL_VERIFICATION,
): Promise<void> => {
  const blockKey = otpKeys.block(email, purpose);
  const attemptKey = otpKeys.attempts(email, purpose);
  const otpKey = otpKeys.otp(email, purpose);

  const isBlocked = await redis.get(blockKey);
  if (isBlocked) {
    throw new BadRequestError(
      "Too many failed attempts. Please try again after 30 minutes.",
    );
  }

  const storedOtp = await redis.get(otpKey);
  if (!storedOtp) {
    throw new BadRequestError("Invalid or Expired OTP");
  }

  if (
    !safeEqualHex(
      hmacSha256Hex(otp, config.internal_service_secret!),
      storedOtp,
    )
  ) {
    const failedAttempts = Number((await redis.get(attemptKey)) ?? 0) + 1;

    if (failedAttempts > OTP_MAX_ATTEMPTS) {
      await redis
        .multi()
        .set(blockKey, "blocked", "EX", OTP_BLOCK_SECONDS)
        .del(otpKey, attemptKey)
        .exec();

      throw new BadRequestError(
        "Account blocked due to multiple failed OTP attempts. Please try again after 30 minutes.",
      );
    }

    await redis.set(
      attemptKey,
      failedAttempts.toString(),
      "EX",
      OTP_BLOCK_SECONDS,
    );

    throw new BadRequestError(
      `Invalid OTP. ${OTP_MAX_ATTEMPTS - failedAttempts} attempts left.`,
    );
  }

  await redis.del(otpKey, attemptKey);
};

export default verifyOtp;
