import { createRedisClient, type Redis } from "@nexus/redis";
import config from "../config/index.js";
import logger from "../utils/logger.js";

/**
 * Optional Redis: when REDIS_DATABASE_URL is unset the rate limiter fails
 * open (see middlewares/rateLimiter.ts), so catalog-service still serves
 * traffic. Null is the explicit "no Redis" state everywhere it is consumed.
 */
let redis: Redis | null = null;

if (config.redis.url) {
  redis = createRedisClient({
    url: config.redis.url,
    serviceName: config.serviceName,
    node_env: config.node_env,
  });
} else {
  logger.warn("REDIS_DATABASE_URL not configured — rate limiting disabled (fail-open).");
}

async function disconnectRedis(): Promise<void> {
  if (redis) {
    try {
      await redis.quit();
      logger.info("Redis disconnected.");
    } catch (err) {
      logger.error("Error disconnecting Redis:", err);
    }
  }
}

export { redis, disconnectRedis };
