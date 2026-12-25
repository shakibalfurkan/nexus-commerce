import { z } from "zod";

const envSchema = z.object({
  GATEWAY_URL: z.url().default("http://localhost:8080"),
  NEXT_PUBLIC_CLIENT_TYPE: z.literal("customer-web").default("customer-web"),
  NEXT_PUBLIC_SELLER_APP_URL: z
    .url()
    .default("http://seller.localhost:5173"),
  // Server-only. Shared with gateway and the dashboard proxies to sign the real
  // browser IP for identity-service rate limiting.
  CLIENT_IP_HMAC_SECRET: z.string().default(""),
});

export const env = envSchema.parse(process.env);
