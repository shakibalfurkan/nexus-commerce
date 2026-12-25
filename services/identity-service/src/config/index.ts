import { loadEnv } from "@nexus/config";
import { z as zod } from "zod";

loadEnv();

/**
 * Optional env values: an empty (or whitespace-only) entry is treated as
 * "unset". dotenv turns `FOO=` into `""`, which is a valid string to Zod and
 * would otherwise bypass every `.default(...)` downstream.
 */
const optionalString = zod
  .string()
  .optional()
  .transform((value) =>
    value === undefined || value.trim() === "" ? undefined : value,
  );

const envSchema = zod.object({
  NODE_ENV: zod
    .enum(["development", "production", "test"])
    .default("development"),
  SERVICE_NAME: zod.string().default("identity-service"),
  PORT: zod.coerce.number().default(5000),
  DATABASE_URL: zod.string().min(1),
  REDIS_DATABASE_URL: zod.string().min(1),
  KAFKA_BROKER: zod.string().min(1),
  KAFKA_USERNAME: zod.string().min(1),
  KAFKA_PASSWORD: zod.string().min(1),
  ACCESS_TOKEN_SECRET: zod.string().min(1),
  ACCESS_TOKEN_EXPIRES_IN: zod.string().default("15m"),
  REFRESH_TOKEN_SECRET: zod.string().min(1),
  REFRESH_TOKEN_EXPIRES_IN: zod.string().default("7d"),
  JWT_ISSUER: zod.string().default("nexus-identity"),
  JWT_AUDIENCE: zod.string().default("nexus-clients"),
  PASSWORD_RESET_TOKEN_SECRET: zod.string().min(1),
  PASSWORD_RESET_TOKEN_EXPIRES_IN: zod.string().default("15m"),
  BCRYPT_SALT_ROUND: zod.coerce.number().default(12),
  INTERNAL_SERVICE_SECRET: zod.string().min(1),
  OUTBOX_SWEEP_INTERVAL_MS: zod.coerce
    .number()
    .int()
    .positive()
    .default(20 * 60 * 1000),
  CUSTOMER_CLIENT_URL: zod.string().default("http://localhost:3000"),
  SELLER_CLIENT_URL: zod.string().default("http://seller.localhost:5173"),
  ADMIN_CLIENT_URL: zod.string().default("http://admin.localhost:5174"),
  ALLOWED_ORIGINS: optionalString,
  SUPER_ADMIN_EMAIL: optionalString,
  SUPER_ADMIN_PASSWORD: optionalString,
  SUPER_ADMIN_FIRST_NAME: optionalString,
  SUPER_ADMIN_LAST_NAME: optionalString,
});

const env = envSchema.parse(process.env);

const config = {
  node_env: env.NODE_ENV,
  serviceName: env.SERVICE_NAME,
  port: env.PORT,
  redis: { url: env.REDIS_DATABASE_URL },
  kafka: {
    broker: env.KAFKA_BROKER,
    username: env.KAFKA_USERNAME,
    password: env.KAFKA_PASSWORD,
  },
  jwt: {
    access_token_secret: env.ACCESS_TOKEN_SECRET,
    access_token_expires_in: env.ACCESS_TOKEN_EXPIRES_IN,
    refresh_token_secret: env.REFRESH_TOKEN_SECRET,
    refresh_token_expires_in: env.REFRESH_TOKEN_EXPIRES_IN,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    password_reset_token_secret: env.PASSWORD_RESET_TOKEN_SECRET,
    password_reset_token_expires_in: env.PASSWORD_RESET_TOKEN_EXPIRES_IN,
  },
  bcrypt_salt_round: env.BCRYPT_SALT_ROUND,
  internal_service_secret: env.INTERNAL_SERVICE_SECRET,
  outbox: {
    sweep_interval_ms: env.OUTBOX_SWEEP_INTERVAL_MS,
  },
  super_admin_email: env.SUPER_ADMIN_EMAIL,
  super_admin_password: env.SUPER_ADMIN_PASSWORD,
  super_admin_first_name: env.SUPER_ADMIN_FIRST_NAME,
  super_admin_last_name: env.SUPER_ADMIN_LAST_NAME,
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
