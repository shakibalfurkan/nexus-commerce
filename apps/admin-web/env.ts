import { z } from "zod";

const envSchema = z.object({
  VITE_GATEWAY_URL: z.url().default("http://localhost:8080"),
  VITE_CLIENT_TYPE: z.literal("admin-web").default("admin-web"),
  VITE_CUSTOMER_APP_URL: z.url().default("http://localhost:3000"),
});

export const env = envSchema.parse(import.meta.env);
