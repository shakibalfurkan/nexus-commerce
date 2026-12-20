import { createRateLimiter } from "@nexus/service-kit";
import logger from "../utils/logger.js";
import { redis } from "../lib/redis.js";

/**
 * Identity sliding-window limiter (`identity:rl:<route>:<subject>`, always
 * TTL'd). Supports per-email limits on login/register routes. Fails open on
 * Redis errors per the shared limiter policy.
 */
export const rateLimiter = createRateLimiter({
  redis,
  logger,
  prefix: "identity:rl",
});
