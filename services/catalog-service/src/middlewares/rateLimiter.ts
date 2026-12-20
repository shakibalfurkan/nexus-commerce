import { createRateLimiter } from "@nexus/service-kit";
import logger from "../utils/logger.js";
import { redis } from "../lib/redis.js";

/**
 * Catalog sliding-window limiter (`catalog:rl:<route>:<subject>`, always
 * TTL'd), supporting per-user keys on authenticated write routes.
 */
export const rateLimiter = createRateLimiter({
  redis,
  logger,
  prefix: "catalog:rl",
});
