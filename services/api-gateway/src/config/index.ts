import { loadEnv, requireEnv } from "@nexus/config";

loadEnv();

const parseTrustProxy = (
  value: string | undefined,
): number | boolean | string => {
  const raw = value?.trim();
  if (!raw) return 1;
  if (raw === "false") return false;
  if (raw === "true") return true;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
};

const config = {
  node_env: process.env.NODE_ENV || "development",
  serviceName: process.env.SERVICE_NAME || "api-gateway",
  port: Number(process.env.PORT) || 8080,

  // Express `trust proxy` setting. Defaults to one edge hop; set the exact
  // hop count or trusted proxy subnet list for the deployment topology.
  trust_proxy: parseTrustProxy(process.env.TRUST_PROXY),

  client_ip: {
    hmac_secret: process.env.CLIENT_IP_HMAC_SECRET || "",
    max_skew_ms: Number(process.env.CLIENT_IP_HMAC_MAX_SKEW_MS) || 5 * 60 * 1000,
  },

  redis: {
    url: process.env.REDIS_DATABASE_URL,
  },

  proxy_timeout: Number(process.env.PROXY_TIMEOUT) || 30000,

  circuit_breaker: {
    threshold: Number(process.env.CIRCUIT_BREAKER_THRESHOLD) || 5,
    timeout: Number(process.env.CIRCUIT_BREAKER_TIMEOUT) || 60000,
    reset_timeout: Number(process.env.CIRCUIT_BREAKER_RESET_TIMEOUT) || 30000,
  },

  rate_limit_window_ms: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000,
  rate_limit_max: Number(process.env.RATE_LIMIT_MAX) || 200,

  // Every proxied service target is required: http-proxy-middleware rejects an
  // empty target at startup, so fail fast with the exact missing variable name.
  identity_service_url: requireEnv("IDENTITY_SERVICE_URL"),

  catalog_service_url: requireEnv("CATALOG_SERVICE_URL"),

  order_service_url: requireEnv("ORDER_SERVICE_URL"),

  allowed_origins:
    process.env.ALLOWED_ORIGINS?.split(",").map((origin) => origin.trim()) ??
    [],

  cors_max_age: Number(process.env.CORS_MAX_AGE) || 86400,
} as const;

export default config;
