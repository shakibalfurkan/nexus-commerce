import { defineConfig } from "vitest/config";

const testDatabaseUrl = process.env.ORDER_TEST_DATABASE_URL;

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    env: {
      NODE_ENV: "test",
      SERVICE_NAME: "order-service",
      PORT: "5002",
      DATABASE_URL:
        testDatabaseUrl ?? "postgresql://unused:unused@127.0.0.1:5432/order_test",
      DB_POOL_MAX: "5",
      OUTBOX_SWEEP_INTERVAL_MS: "1200000",
      ACCESS_TOKEN_SECRET: "test-access-secret",
      JWT_ISSUER: "nexus-identity",
      JWT_AUDIENCE: "nexus-clients",
      INTERNAL_SERVICE_SECRET: "test-internal-secret",
      IDENTITY_SERVICE_URL: "http://identity.test",
      CATALOG_SERVICE_URL: "http://catalog.test",
      PAYMENT_PROVIDER: "stripe",
      STRIPE_SECRET_KEY: "sk_test_unit_test_key",
      STRIPE_WEBHOOK_SECRET: "whsec_unit_test_secret",
      PAYMENT_WINDOW_MS: "1800000",
      SUPPORTED_CURRENCIES: "USD,EUR,GBP,CAD,AUD",
    },
    // Integration tests share one test database (cleared per test), so files
    // must not run concurrently against it.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
