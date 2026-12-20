import { UnauthorizedError } from "@nexus/errors";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { identityKeys } from "./identityKeys.js";

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_SECONDS = 15 * 60;
const FAILURE_WINDOW_SECONDS = 15 * 60;

/**
 * Login lockout lives in Redis, not Postgres. Neon compute is kept asleep by
 * avoiding a write on every failed password; the durable account state
 * (deletion/suspension) stays in Postgres.
 */
export async function checkLockout(userId: string): Promise<void> {
  if (await redis.get(identityKeys.loginLock(userId))) {
    // Deliberately identical to the invalid-credentials response: revealing
    // "this account is locked" would confirm that the email exists.
    throw new UnauthorizedError("Invalid email or password");
  }
}

export async function handleFailedLogin(userId: string): Promise<void> {
  const failureKey = identityKeys.loginFailures(userId);
  const attempts = await redis.incr(failureKey);

  if (attempts === 1) {
    await redis.expire(failureKey, FAILURE_WINDOW_SECONDS);
  }

  if (attempts >= MAX_LOGIN_ATTEMPTS) {
    await redis
      .multi()
      .set(identityKeys.loginLock(userId), "locked", "EX", LOCK_DURATION_SECONDS)
      .del(failureKey)
      .exec();
  }
}

export async function resetLoginAttempts(userId: string): Promise<void> {
  await redis.del(identityKeys.loginFailures(userId));
  await prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });
}
