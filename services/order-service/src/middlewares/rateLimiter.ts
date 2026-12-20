import { createRateLimiter } from "@nexus/service-kit";
import logger from "../utils/logger.js";
import { redis } from "../lib/redis.js";

/**
 * Order sliding-window limiter (`order:rl:<route>:<subject>`, always TTL'd),
 * supporting per-user keys on cart/checkout routes. Fails open on Redis errors.
 */
export const rateLimiter = createRateLimiter({
  redis,
  logger,
  prefix: "order:rl",
  defaultMaxRequests: 30,
});
