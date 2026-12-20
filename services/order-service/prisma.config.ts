/// <reference types="node" />

// Prisma CLI configuration (migrations + generate).
//
// Runtime code (`src/lib/prisma.ts`) always uses the POOLED `DATABASE_URL`.
// The CLI prefers `DIRECT_DATABASE_URL` (non-pooled Neon endpoint); when it is
// absent we fall back to `DATABASE_URL` so generate/migrate still work locally.
import { loadEnv } from "@nexus/config";
import { defineConfig } from "prisma/config";

loadEnv();

const databaseUrl =
  process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;

if (!process.env.DIRECT_DATABASE_URL) {
  console.warn(
    "[prisma] DIRECT_DATABASE_URL is not set — falling back to DATABASE_URL for migrations. " +
      "Set DIRECT_DATABASE_URL to the non-pooled Neon connection string if DDL fails.",
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: databaseUrl,
  },
});
