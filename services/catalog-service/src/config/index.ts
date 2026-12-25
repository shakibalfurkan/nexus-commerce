import { loadEnv } from "@nexus/config";
import { z as zod } from "zod";

loadEnv();

/**
 * Optional env values: an empty (or whitespace-only) entry is treated as
 * "unset". dotenv turns `FOO=` into `""`, which would otherwise bypass
 * every `.default(...)` downstream. Copied from identity-service.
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
  SERVICE_NAME: zod.string().default("catalog-service"),
  PORT: zod.coerce.number().default(5001),
  MONGODB_URI: zod.string().min(1),
  MONGO_POOL_MAX: zod.coerce.number().int().positive().default(10),
  OUTBOX_SWEEP_INTERVAL_MS: zod.coerce
    .number()
    .int()
    .positive()
    .default(20 * 60 * 1000),
  KAFKA_BROKER: optionalString,
  KAFKA_USERNAME: optionalString,
  KAFKA_PASSWORD: optionalString,
  REDIS_DATABASE_URL: optionalString,
  ACCESS_TOKEN_SECRET: zod.string().min(1),
  JWT_ISSUER: zod.string().default("nexus-identity"),
  JWT_AUDIENCE: zod.string().default("nexus-clients"),
  INTERNAL_SERVICE_SECRET: zod.string().min(1),
  IDENTITY_SERVICE_URL: optionalString,
  CLOUDINARY_CLOUD_NAME: optionalString,
  CLOUDINARY_API_KEY: optionalString,
  CLOUDINARY_API_SECRET: optionalString,
  CUSTOMER_CLIENT_URL: zod.string().default("http://localhost:3000"),
  SELLER_CLIENT_URL: zod.string().default("http://seller.localhost:5173"),
  ADMIN_CLIENT_URL: zod.string().default("http://admin.localhost:5174"),
  ALLOWED_ORIGINS: optionalString,
});

const env = envSchema.parse(process.env);

const config = {
  node_env: env.NODE_ENV,
  serviceName: env.SERVICE_NAME,
  port: env.PORT,
  mongo: { uri: env.MONGODB_URI, poolMax: env.MONGO_POOL_MAX },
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
  outbox: { sweep_interval_ms: env.OUTBOX_SWEEP_INTERVAL_MS },
  cloudinary: {
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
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

export const cloudinaryConfigured = Boolean(
  env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET,
);

export default config;
