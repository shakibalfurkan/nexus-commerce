import type { IncomingMessage, ServerResponse } from "node:http";
import { createGatewayProxyHandler } from "@nexus/auth-client/server";

const gatewayUrl =
  process.env.GATEWAY_URL ??
  process.env.VITE_GATEWAY_URL ??
  "http://localhost:8080";

const proxyHandler = createGatewayProxyHandler({
  gatewayUrl,
  clientType: "seller-web",
  hmacSecret: process.env.CLIENT_IP_HMAC_SECRET ?? "",
  routePrefix: "/api",
});

/**
 * Production same-origin `/api/*` proxy for the seller dashboard (Vercel Node
 * function or equivalent). Keeps auth cookies first-party and signs the real
 * browser IP for gateway/identity rate limits.
 */
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await proxyHandler(req, res);
}
