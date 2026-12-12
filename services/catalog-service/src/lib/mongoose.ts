import mongoose, { type ClientSession } from "mongoose";
import config from "../config/index.js";
import logger from "../utils/logger.js";

/**
 * Instantiated Mongo connection (lib/, per AGENTS.md — config/ holds only
 * the plain URI/pool settings). `bufferCommands:false` so a lost connection
 * fails fast instead of queueing operations into a hang. `autoIndex` is off
 * in production: indexes are managed explicitly via `db:sync-indexes`.
 */
export async function connectMongoose(): Promise<void> {
  mongoose.set("bufferCommands", false);
  await mongoose.connect(config.mongo.uri, {
    maxPoolSize: config.mongo.poolMax,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 30_000,
    autoIndex: config.node_env !== "production",
  });
  logger.info("MongoDB connected.");

  mongoose.connection.on("error", (err) => {
    logger.error("MongoDB connection error", {
      error: err instanceof Error ? err.message : String(err),
    });
  });
}

export async function disconnectMongoose(): Promise<void> {
  try {
    await mongoose.disconnect();
    logger.info("MongoDB disconnected.");
  } catch (err) {
    logger.error("Error disconnecting MongoDB:", err);
  }
}

function isTransientTransactionError(err: unknown): boolean {
  const labels =
    err !== null && typeof err === "object" && "errorLabels" in err
      ? (err as { errorLabels?: unknown }).errorLabels
      : undefined;
  return Array.isArray(labels) && labels.includes("TransientTransactionError");
}

/**
 * Runs `fn` inside a Mongo transaction with bounded retries on transient
 * aborts (write conflicts etc.). The outbox invariant depends on this:
 * entity write + aggregate updates + outbox insert are one atomic unit.
 * Callers MUST call triggerOutbox() only after this resolves (commit).
 */
export async function withMongoTransaction<T>(
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const maxAttempts = 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result!: T;
      await session.withTransaction(async () => {
        result = await fn(session);
      });
      return result;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && isTransientTransactionError(err)) {
        logger.warn(
          `Transient transaction error (attempt ${attempt}/${maxAttempts}) — retrying`,
          { error: err instanceof Error ? err.message : String(err) },
        );
        continue;
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }
  throw lastError;
}
