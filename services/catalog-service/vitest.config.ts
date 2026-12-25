import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Config parses env (and throws on missing required vars) at import time;
    // test/db.ts owns the replica set, connection URI, indexes, per-test clear,
    // and teardown, and exports testDbUri.
    env: {
      NODE_ENV: "test",
      SERVICE_NAME: "catalog-service",
      PORT: "5001",
      // Placeholder so config can load while test/db.ts starts the replica
      // set; the setup file replaces this with the real test URI before app
      // imports are evaluated.
      MONGODB_URI: "mongodb://127.0.0.1:27017/catalog-test",
      ACCESS_TOKEN_SECRET: "test-access-secret",
      JWT_ISSUER: "nexus-identity",
      JWT_AUDIENCE: "nexus-clients",
      INTERNAL_SERVICE_SECRET: "test-internal-secret",
      IDENTITY_SERVICE_URL: "http://identity.test",
    },
    setupFiles: ["./test/db.ts"],
    // Each test file gets its own replica set/DB through test/db.ts, cleared
    // per test. Keep files sequential so the shared Redis rate-limit reset
    // cannot race between workers.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
