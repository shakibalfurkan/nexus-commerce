import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from "node:http";

export const CLIENT_IP_HEADER = "x-nexus-client-ip";
export const CLIENT_IP_TIMESTAMP_HEADER = "x-nexus-client-ip-timestamp";
export const CLIENT_IP_SIGNATURE_HEADER = "x-nexus-client-ip-signature";
const SIGNATURE_CONTEXT = "nexus-client-ip:v1";
const MAX_PROXY_BODY_BYTES = 1024 * 1024;

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
]);

const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "authorization",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "sec-fetch-site",
  "user-agent",
  "x-client-type",
  "x-request-id",
] as const;

function firstHeader(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

export function normalizeClientIp(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const withoutMappedPrefix = trimmed.startsWith("::ffff:")
    ? trimmed.slice("::ffff:".length)
    : trimmed;
  return isIP(withoutMappedPrefix) !== 0 ? withoutMappedPrefix : null;
}

export interface PlatformClientIpOptions {
  /**
   * Trust Vercel's edge-written headers. Defaults to true only when the code is
   * actually running on Vercel (`VERCEL=1`); direct requests to a non-Vercel
   * server must not be able to choose their own signed IP.
   */
  trustPlatformHeaders?: boolean | undefined;
}

/**
 * Resolve the browser IP from trusted Vercel edge headers. Only used when the
 * runtime is Vercel (or explicitly enabled); otherwise returns null so callers
 * fall back to the socket peer address.
 */
export function resolvePlatformClientIp(
  headers: IncomingHttpHeaders,
  options: PlatformClientIpOptions = {},
): string | null {
  const trustPlatformHeaders =
    options.trustPlatformHeaders ?? process.env.VERCEL === "1";
  if (!trustPlatformHeaders) return null;

  const candidates = [
    firstHeader(headers, "x-vercel-forwarded-for")?.split(",")[0],
    firstHeader(headers, "x-real-ip"),
    firstHeader(headers, "x-forwarded-for")?.split(",")[0],
  ];

  for (const candidate of candidates) {
    const ip = normalizeClientIp(candidate);
    if (ip) return ip;
  }
  return null;
}

export function signClientIpHeaders(
  ip: string,
  secret: string,
  timestamp: number = Date.now(),
): Record<string, string> {
  const normalized = normalizeClientIp(ip);
  if (!normalized || !secret) return {};

  const signature = createHmac("sha256", secret)
    .update(`${SIGNATURE_CONTEXT}:${normalized}:${timestamp}`)
    .digest("hex");

  return {
    [CLIENT_IP_HEADER]: normalized,
    [CLIENT_IP_TIMESTAMP_HEADER]: String(timestamp),
    [CLIENT_IP_SIGNATURE_HEADER]: signature,
  };
}

export interface GatewayProxyOptions {
  gatewayUrl: string;
  /** Surface identifier sent as X-Client-Type (never taken from the browser). */
  clientType: string;
  hmacSecret?: string;
  /** Route prefix on the serverless function, e.g. `/api/gateway`. */
  routePrefix?: string;
  /** Override Vercel runtime detection for platform IP headers (tests). */
  trustPlatformHeaders?: boolean | undefined;
}

async function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > MAX_PROXY_BODY_BYTES) {
      throw new Error("REQUEST_TOO_LARGE");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Production serverless `/api/*` proxy for the Vite dashboards. Runs on the
 * same origin as the app so cookie refresh stays first-party, signs the real
 * browser IP for gateway rate limits, and relays every Set-Cookie header.
 */
export function createGatewayProxyHandler(
  options: GatewayProxyOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const gatewayUrl = options.gatewayUrl.replace(/\/+$/, "");
  const routePrefix = (options.routePrefix ?? "/api/gateway").replace(/\/+$/, "");
  const hmacSecret = options.hmacSecret ?? "";

  return async (req, res) => {
    try {
      const method = (req.method ?? "GET").toUpperCase();
      const rawUrl = req.url ?? "/";
      const url = new URL(rawUrl, "https://nexus.invalid");
      const hasRoutePrefix =
        url.pathname === routePrefix ||
        url.pathname.startsWith(`${routePrefix}/`);
      const upstreamPath = hasRoutePrefix
        ? `${url.pathname.slice(routePrefix.length) || "/"}${url.search}`
        : `${url.pathname}${url.search}`;

      let body: Buffer | undefined;
      if (method !== "GET" && method !== "HEAD") {
        body = await readRequestBody(req);
      }

      const headers = new Headers();
      for (const name of FORWARDED_REQUEST_HEADERS) {
        const value = firstHeader(req.headers, name);
        if (value !== undefined) headers.set(name, value);
      }
      headers.set("x-client-type", options.clientType);

      const clientIp =
        resolvePlatformClientIp(req.headers, {
          trustPlatformHeaders: options.trustPlatformHeaders,
        }) ?? normalizeClientIp(req.socket.remoteAddress);
      if (clientIp && hmacSecret) {
        for (const [name, value] of Object.entries(
          signClientIpHeaders(clientIp, hmacSecret),
        )) {
          headers.set(name, value);
        }
      }

      const upstream = await fetch(`${gatewayUrl}${upstreamPath}`, {
        method,
        headers,
        ...(body && body.length > 0 ? { body: new Uint8Array(body) } : {}),
        redirect: "manual",
      });

      const responseBody =
        method === "HEAD" || upstream.status === 204 || upstream.status === 304
          ? Buffer.alloc(0)
          : Buffer.from(await upstream.arrayBuffer());

      res.statusCode = upstream.status;
      upstream.headers.forEach((value, name) => {
        const lower = name.toLowerCase();
        if (lower === "set-cookie" || HOP_BY_HOP.has(lower)) return;
        res.setHeader(name, value);
      });
      res.setHeader("X-Content-Type-Options", "nosniff");
      // Every route behind this proxy is an auth/session API. Never allow an
      // intermediary or browser cache to store a session or user response.
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Length", String(responseBody.length));

      const cookieHeaders = (
        upstream.headers as Headers & { getSetCookie?: () => string[] }
      ).getSetCookie?.();
      if (cookieHeaders && cookieHeaders.length > 0) {
        res.setHeader("Set-Cookie", cookieHeaders);
      } else {
        const single = upstream.headers.get("set-cookie");
        if (single) res.setHeader("Set-Cookie", single);
      }

      res.end(responseBody);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }

      const tooLarge =
        error instanceof Error && error.message === "REQUEST_TOO_LARGE";
      res.statusCode = tooLarge ? 413 : 502;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      res.end(
        JSON.stringify({
          success: false,
          message: tooLarge
            ? "Request body is too large."
            : "Gateway is temporarily unavailable.",
          errors: [],
        }),
      );
    }
  };
}
