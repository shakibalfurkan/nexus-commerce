import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Config parses env (and throws on missing required vars) at import time;
    // test DB connection itself is provided by tests/helpers/testDb.ts.
    env: {
      NODE_ENV: "test",
      SERVICE_NAME: "catalog-service",
      PORT: "5001",
      MONGODB_URI: "mongodb://127.0.0.1:27017/catalog-test",
      ACCESS_TOKEN_SECRET: "test-access-secret",
      JWT_ISSUER: "nexus-identity",
      JWT_AUDIENCE: "nexus-clients",
      INTERNAL_SERVICE_SECRET: "test-internal-secret",
      IDENTITY_SERVICE_URL: "http://identity.test",
    },
    // Integration suites share one test database (clearDb per test), so
    // test files must not run concurrently against it.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
