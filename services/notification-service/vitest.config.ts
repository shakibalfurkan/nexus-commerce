import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Config modules parse env at import time (requireEnv throws on missing
    // Kafka vars); provide dummies so imports succeed without a broker.
    env: {
      KAFKA_BROKER: "localhost:9092",
      KAFKA_USERNAME: "test",
      KAFKA_PASSWORD: "test",
      DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      REDIS_DATABASE_URL: "redis://localhost:6379",
    },
  },
});
