import { createServer, type Server } from "http";
import { createApp } from "./app.js";
import config from "./config/index.js";
import { eventBus } from "./events/eventBus.js";
import { disconnectPrisma, prisma } from "./lib/prisma.js";
import logger from "./utils/logger.js";
import { startOutboxPoller, stopOutboxPoller } from "./events/outboxPoller.js";
import { startDeadLetterConsumer } from "./modules/dead-letter-event/startDeadLetterConsumer.js";
import {
  hasSuperAdmin,
  validateSuperAdminEnv as validateSuperAdminEnvThrow,
  bootstrapSuperAdminWithRetry,
} from "./bootstrap/superAdmin.js";
import { disconnectRedis, redis } from "./lib/redis.js";

let server: Server;
const port = process.env.PORT || config.port;

async function main(): Promise<void> {
  try {
    // Verify Prisma connection
    await prisma.$connect();
    logger.info("Prisma connected to database.");

    // Verify Redis connection
    await redis!.ping();
    logger.info("Redis Database handshake verified successfully.");

    // Connect the producer once at startup through the service's EventBus, so
    // a broker misconfiguration fails fast here rather than on first publish.
    if (eventBus) {
      await eventBus.connect();
      logger.info("Kafka producer connected successfully.");

      // Start the event-triggered outbox drain (startup drain + fallback sweep)
      await startOutboxPoller();

      // Subscribe the central dead-letter consumer to the DLQ topic
      await startDeadLetterConsumer();
    } else {
      logger.warn(
        "Kafka credentials not configured — event publishing and outbox poller disabled.",
      );
    }

    // Phase A: check SUPER_ADMIN existence before listening.
    const superAdminExists = await hasSuperAdmin();
    if (superAdminExists) {
      logger.info("SUPER_ADMIN already exists; skipping bootstrap.");
    } else {
      // validate env vars now (aborts on missing/invalid)
      validateSuperAdminEnvThrow();
    }

    // Create app
    const app = createApp();
    server = createServer(app);
    server.listen(port, () => {
      logger.info(`Nexus ${config.serviceName} is running on port ${port}`);

      // Phase B: create after listening, with retries.
      if (!superAdminExists) {
        bootstrapSuperAdminWithRetry()
          .then(() => logger.info("SUPER_ADMIN bootstrap done; continuing."))
          .catch((err) => {
            logger.error("SUPER_ADMIN bootstrap failed", { error: err });
            process.exit(1);
          });
      }
    });
  } catch (err) {
    logger.error("Failed to start server:", err);
    process.exit(1);
  }
}

// ─── Graceful Shutdown
const shutdown = async (signal: string) => {
  logger.info(`${signal} received. Starting graceful shutdown sequence...`);

  const watchdog = setTimeout(() => {
    logger.error(
      `Forced shutdown executed. Graceful cleanup timed out after 10s.`,
    );
    process.exit(1);
  }, 10_000);

  watchdog.unref();

  try {
    if (server) {
      logger.info("Severing active HTTP connections and stopping listener...");

      server.closeAllConnections();

      await new Promise<void>((resolve) => {
        server.close(() => {
          logger.info("HTTP server listener closed successfully.");
          resolve();
        });
      });
    }

    logger.info("Closing stateful infrastructure channels...");

    await Promise.allSettled([
      stopOutboxPoller(),
      disconnectRedis(),
      eventBus ? eventBus.disconnect() : Promise.resolve(),
      disconnectPrisma(),
    ]);

    logger.info(
      "All stateful connections closed cleanly. Graceful exit success.",
    );
    process.exit(0);
  } catch (error) {
    logger.error(
      "An error occurred during the graceful shutdown sequence:",
      error,
    );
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
