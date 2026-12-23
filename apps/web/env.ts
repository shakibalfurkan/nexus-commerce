import { z } from "zod";

const envSchema = z.object({
  GATEWAY_URL: z.url().default("http://localhost:8080"),
  NEXT_PUBLIC_CLIENT_TYPE: z.literal("customer-web").default("customer-web"),
});

export const env = envSchema.parse(process.env);
