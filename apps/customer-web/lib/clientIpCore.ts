import crypto from "node:crypto";
import { isIP } from "node:net";

export const CLIENT_IP_HEADER = "x-nexus-client-ip";
export const CLIENT_IP_TIMESTAMP_HEADER = "x-nexus-client-ip-timestamp";
export const CLIENT_IP_SIGNATURE_HEADER = "x-nexus-client-ip-signature";
const SIGNATURE_CONTEXT = "nexus-client-ip:v1";

export type HeaderReader = { get(name: string): string | null };

export interface PlatformClientIpOptions {
  /** Trust Vercel edge headers; defaults to `VERCEL=1` runtime detection. */
  trustPlatformHeaders?: boolean | undefined;
}

export function normalizeClientIp(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalized = trimmed.startsWith("::ffff:")
    ? trimmed.slice("::ffff:".length)
    : trimmed;
  return isIP(normalized) !== 0 ? normalized : null;
}

/**
 * Resolves the browser IP from Vercel's edge headers only when running on
 * Vercel. A request hitting a non-Vercel server directly must not be able to
 * spoof `x-real-ip` / `x-forwarded-for` and choose the signed IP.
 */
export function resolveRequestClientIp(
  headers: HeaderReader,
  options: PlatformClientIpOptions = {},
): string | null {
  const trustPlatformHeaders =
    options.trustPlatformHeaders ?? process.env.VERCEL === "1";
  if (!trustPlatformHeaders) return null;

  const candidates = [
    headers.get("x-vercel-forwarded-for")?.split(",")[0],
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for")?.split(",")[0],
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
  if (!secret) return {};
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${SIGNATURE_CONTEXT}:${ip}:${timestamp}`)
    .digest("hex");

  return {
    [CLIENT_IP_HEADER]: ip,
    [CLIENT_IP_TIMESTAMP_HEADER]: String(timestamp),
    [CLIENT_IP_SIGNATURE_HEADER]: signature,
  };
}

export function signedClientIpHeadersFromHeaders(
  sourceHeaders: HeaderReader,
  secret: string,
  nowMs: number = Date.now(),
  options: PlatformClientIpOptions = {},
): Record<string, string> {
  const ip = resolveRequestClientIp(sourceHeaders, options);
  if (!ip || !secret) return {};
  return signClientIpHeaders(ip, secret, nowMs);
}
