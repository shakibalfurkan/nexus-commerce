import { z } from "zod";

const envSchema = z.object({
  VITE_GATEWAY_URL: z.url().default("http://localhost:8080"),
  VITE_CLIENT_TYPE: z.literal("seller-web").default("seller-web"),
});

export const env = envSchema.parse(import.meta.env);
