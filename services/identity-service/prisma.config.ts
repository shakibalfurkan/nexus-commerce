/// <reference types="node" />

// Prisma CLI configuration (migrations + generate).
//
// Runtime code (`src/lib/prisma.ts`) always uses the POOLED `DATABASE_URL`.
// The CLI prefers `DIRECT_DATABASE_URL` (the non-pooled Neon endpoint) because
// DDL through a pooled connection can fail. When it is absent we fall back to
// `DATABASE_URL` so `prisma generate` still works for contributors without a
// direct URL, with a clear warning.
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
