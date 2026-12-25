import { loadEnv } from "@nexus/config";
import { z as zod } from "zod";

loadEnv();

/** Empty env entries (`FOO=`) are treated as unset, matching the other services. */
const optionalString = zod
  .string()
  .optional()
  .transform((value) =>
    value === undefined || value.trim() === "" ? undefined : value.trim(),
  );

const currencyList = zod
  .string()
  .default("USD,EUR,GBP,CAD,AUD")
  .transform((value) =>
    value
      .split(",")
      .map((code) => code.trim().toUpperCase())
      .filter(Boolean),
  )
  .refine(
    (codes) =>
      codes.length > 0 &&
      new Set(codes).size === codes.length &&
      codes.every((code) => /^[A-Z]{3}$/.test(code)),
    "SUPPORTED_CURRENCIES must be a comma-separated list of unique ISO 4217 codes",
  );

const envSchema = zod
  .object({
    NODE_ENV: zod
      .enum(["development", "production", "test"])
      .default("development"),
    SERVICE_NAME: zod.string().default("order-service"),
    PORT: zod.coerce.number().int().positive().default(5002),
    DATABASE_URL: zod.string().min(1),
    DB_POOL_MAX: zod.coerce.number().int().positive().default(10),
    OUTBOX_SWEEP_INTERVAL_MS: zod.coerce
      .number()
      .int()
      .positive()
      .default(20 * 60 * 1000),
    REDIS_DATABASE_URL: optionalString,
    KAFKA_BROKER: optionalString,
    KAFKA_USERNAME: optionalString,
    KAFKA_PASSWORD: optionalString,
    ACCESS_TOKEN_SECRET: zod.string().min(1),
    JWT_ISSUER: zod.string().default("nexus-identity"),
    JWT_AUDIENCE: zod.string().default("nexus-clients"),
    INTERNAL_SERVICE_SECRET: zod.string().min(1),
    IDENTITY_SERVICE_URL: zod.string().min(1),
    CATALOG_SERVICE_URL: zod.string().min(1),
    PAYMENT_PROVIDER: zod.enum(["stripe"]).default("stripe"),
    // Test mode is enforced in every environment (local + deployed): live
    // Stripe keys are rejected at boot so a portfolio deployment cannot
    // accidentally move real money.
    STRIPE_SECRET_KEY: zod
      .string()
      .regex(
        /^(sk|rk)_test_/,
        "STRIPE_SECRET_KEY must be a Stripe TEST-MODE key (sk_test_... or rk_test_...)",
      ),
    STRIPE_WEBHOOK_SECRET: zod.string().min(1),
    PAYMENT_WINDOW_MS: zod.coerce
      .number()
      .int()
      .positive()
      .default(30 * 60 * 1000),
    SUPPORTED_CURRENCIES: currencyList,
    CUSTOMER_CLIENT_URL: zod.string().default("http://localhost:3000"),
    SELLER_CLIENT_URL: zod.string().default("http://seller.localhost:5173"),
    ADMIN_CLIENT_URL: zod.string().default("http://admin.localhost:5174"),
    ALLOWED_ORIGINS: optionalString,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
      if (!env.REDIS_DATABASE_URL) {
        ctx.addIssue({
          code: "custom",
          path: ["REDIS_DATABASE_URL"],
          message: "REDIS_DATABASE_URL is required in production (cart storage)",
        });
      }
      if (
        !env.KAFKA_BROKER ||
        !env.KAFKA_USERNAME ||
        !env.KAFKA_PASSWORD
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["KAFKA_BROKER"],
          message:
            "KAFKA_BROKER, KAFKA_USERNAME and KAFKA_PASSWORD are required in production",
        });
      }
    }
  });

const env = envSchema.parse(process.env);

const config = {
  node_env: env.NODE_ENV,
  serviceName: env.SERVICE_NAME,
  port: env.PORT,
  db: { poolMax: env.DB_POOL_MAX },
  redis: { url: env.REDIS_DATABASE_URL },
  kafka: {
    broker: env.KAFKA_BROKER,
    username: env.KAFKA_USERNAME,
    password: env.KAFKA_PASSWORD,
  },
  jwt: {
    access_token_secret: env.ACCESS_TOKEN_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  },
  internal_service_secret: env.INTERNAL_SERVICE_SECRET,
  identity_service_url: env.IDENTITY_SERVICE_URL,
  catalog_service_url: env.CATALOG_SERVICE_URL,
  outbox: { sweep_interval_ms: env.OUTBOX_SWEEP_INTERVAL_MS },
  payment: {
    provider: env.PAYMENT_PROVIDER,
    window_ms: env.PAYMENT_WINDOW_MS,
    supported_currencies: env.SUPPORTED_CURRENCIES as readonly string[],
  },
  stripe: {
    secret_key: env.STRIPE_SECRET_KEY,
    webhook_secret: env.STRIPE_WEBHOOK_SECRET,
  },
  customer_client_url: env.CUSTOMER_CLIENT_URL,
  seller_client_url: env.SELLER_CLIENT_URL,
  admin_client_url: env.ADMIN_CLIENT_URL,
  allowed_origins: env.ALLOWED_ORIGINS
    ? env.ALLOWED_ORIGINS.split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
    : [],
} as const;

export default config;
