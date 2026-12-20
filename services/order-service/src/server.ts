import { createServer, type Server } from "http";
import { createApp } from "./app.js";
import config from "./config/index.js";
import { eventBus } from "./events/eventBus.js";
import {
  startOutboxPoller,
  stopOutboxPoller,
} from "./events/outboxPoller.js";
import { prisma, disconnectPrisma } from "./lib/prisma.js";
import { disconnectRedis, redis } from "./lib/redis.js";
import logger from "./utils/logger.js";

let server: Server;
const port = config.port;

async function main(): Promise<void> {
  try {
    await prisma.$connect();
    logger.info("Prisma connected to database.");

    if (redis) {
      try {
        await redis.ping();
        logger.info("Redis handshake verified successfully.");
      } catch (err) {
        // Fail-open philosophy: rate limiting degrades, cart still fails closed
        // per request when storage is unreachable.
        logger.warn("Redis ping failed — continuing without rate limiting", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      logger.warn(
        "REDIS_DATABASE_URL not configured — cart disabled and rate limiting fails open.",
      );
    }

    if (eventBus) {
      await eventBus.connect();
      logger.info("Kafka producer connected successfully.");
      await startOutboxPoller();
    } else {
      logger.warn(
        "Kafka credentials not configured — event publishing and outbox poller disabled.",
      );
    }

    const app = createApp();
    server = createServer(app);
    server.listen(port, () => {
      logger.info(`Nexus ${config.serviceName} is running on port ${port}`);
    });
  } catch (err) {
    logger.error("Failed to start server:", err);
    process.exit(1);
  }
}

// ─── Graceful Shutdown (identity/catalog pattern) ───
const shutdown = async (signal: string) => {
  logger.info(`${signal} received. Starting graceful shutdown sequence...`);

  const watchdog = setTimeout(() => {
    logger.error("Forced shutdown executed. Graceful cleanup timed out after 10s.");
    process.exit(1);
  }, 10_000);
  watchdog.unref();

  try {
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }

    await Promise.allSettled([
      stopOutboxPoller(),
      disconnectRedis(),
      eventBus ? eventBus.disconnect() : Promise.resolve(),
      disconnectPrisma(),
    ]);

    logger.info("All stateful connections closed cleanly. Graceful exit success.");
    process.exit(0);
  } catch (error) {
    logger.error("An error occurred during the graceful shutdown sequence:", error);
    process.exit(1);
  }
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception:", err);
  shutdown("uncaughtException");
});

process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled rejection:", reason);
});

main();
