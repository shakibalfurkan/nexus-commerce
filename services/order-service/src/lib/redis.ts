import { createRedisClient, type Redis } from "@nexus/redis";
import config from "../config/index.js";
import logger from "../utils/logger.js";

/**
 * Optional in dev/test: without Redis the cart fails closed (503) and the
 * rate limiter fails open. Production config requires REDIS_DATABASE_URL.
 */
let redis: Redis | null = null;

if (config.redis.url) {
  redis = createRedisClient({
    url: config.redis.url,
    serviceName: config.serviceName,
    node_env: config.node_env,
  });
} else {
  logger.warn(
    "REDIS_DATABASE_URL not configured — cart disabled and rate limiting fails open.",
  );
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
