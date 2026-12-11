import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { loadEnv } from "@nexus/config";
import logger from "../utils/logger.js";
import { InternalServerError } from "@nexus/errors";

loadEnv();

// Runtime uses the POOLED Neon URL. `DIRECT_DATABASE_URL` is only for Prisma
// CLI/migrations (see prisma.config.ts) and must never be used by the app.
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new InternalServerError(
    "DATABASE_URL environment variable is required",
  );
}

const POOL_CONFIG = {
  max: Number(process.env.DB_POOL_MAX) || 10,
  // Fail fast if the database is unreachable instead of hanging a request for
  // a full minute. Neon's connection budget is protected by `max`, not by a
  // long connect timeout.
  connectionTimeoutMillis: 12_000,
  idleTimeoutMillis: 30_000,
  maxUses: 7500,
} as const;

const adapter = new PrismaPg({
  connectionString,
  ...POOL_CONFIG,
});

const prisma = new PrismaClient({
  adapter,
  omit: {
    user: { passwordHash: true },
  },
  log: [
    { level: "query", emit: "event" },
    { level: "error", emit: "stdout" },
    { level: "info", emit: "stdout" },
    { level: "warn", emit: "stdout" },
  ],
  errorFormat: "colorless",
});

prisma.$on("query", (e) => {
  if (e.duration > 1000) {
    // NEVER log `e.params`: auth/user queries bind emails, tokens, reset codes,
    // and password hashes. The SQL text only contains placeholders.
    logger.warn("Slow query detected", {
      query: e.query,
      duration: e.duration,
      target: e.target,
    });
  }
});

async function disconnectPrisma(): Promise<void> {
  try {
    await prisma.$disconnect();
    logger.info("Prisma disconnected from database.");
  } catch (err) {
    logger.error("Error disconnecting Prisma:", err);
  }
}

export { prisma, disconnectPrisma };
export type PrismaClientType = typeof prisma;
