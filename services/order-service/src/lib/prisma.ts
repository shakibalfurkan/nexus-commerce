import { PrismaPg } from "@prisma/adapter-pg";
import { loadEnv } from "@nexus/config";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaClient } from "../generated/prisma/client.js";
import config from "../config/index.js";
import logger from "../utils/logger.js";

loadEnv();

// Runtime uses the POOLED Neon URL. `DIRECT_DATABASE_URL` is CLI/migration-only.
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL environment variable is required");
}

const POOL_CONFIG = {
  max: config.db.poolMax,
  // Fail fast if Neon is unreachable instead of hanging a request for a
  // minute. Pool size protects Neon's connection budget.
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
    // Never log `e.params` (customer emails/addresses, Stripe ids).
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
export type PrismaTransactionClient = Prisma.TransactionClient;
