import crypto from "node:crypto";
import { isIP } from "node:net";
import type { IncomingHttpHeaders } from "node:http";
import type { Request, RequestHandler } from "express";
import logger from "./logger.js";

/**
 * Trusted client-IP forwarding header contract.
 *
 * Frontend servers/BFFs that know the real browser IP sign it with the shared
 * HMAC secret. The gateway accepts the value only when the signature and
 * timestamp are valid, and replaces any inbound X-Forwarded-For with the
 * resolved value before proxying. Arbitrary clients cannot spoof the header.
 */
export const CLIENT_IP_HEADER = "x-nexus-client-ip";
export const CLIENT_IP_TIMESTAMP_HEADER = "x-nexus-client-ip-timestamp";
export const CLIENT_IP_SIGNATURE_HEADER = "x-nexus-client-ip-signature";

export const CLIENT_IP_SIGNATURE_CONTEXT = "nexus-client-ip:v1";

export interface IClientIpConfig {
  hmac_secret: string;
  max_skew_ms: number;
}

export type TClientIpVerification =
  | { ok: true; ip: string }
  | {
      ok: false;
      reason:
        | "absent"
        | "incomplete"
        | "not-configured"
        | "invalid-ip"
        | "invalid-timestamp"
        | "stale"
        | "invalid-signature";
    };

export function signClientIp(
  ip: string,
  timestampMs: number,
  secret: string,
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${CLIENT_IP_SIGNATURE_CONTEXT}:${ip}:${timestampMs}`)
    .digest("hex");
}

function headerValue(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

export function verifySignedClientIp(
  headers: IncomingHttpHeaders,
  config: IClientIpConfig,
  now: number = Date.now(),
): TClientIpVerification {
  const rawIp = headerValue(headers, CLIENT_IP_HEADER);
  const rawTimestamp = headerValue(headers, CLIENT_IP_TIMESTAMP_HEADER);
  const rawSignature = headerValue(headers, CLIENT_IP_SIGNATURE_HEADER);

  if (!rawIp && !rawTimestamp && !rawSignature) {
    return { ok: false, reason: "absent" };
  }

  if (!rawIp || !rawTimestamp || !rawSignature) {
    return { ok: false, reason: "incomplete" };
  }

  if (!config.hmac_secret) {
    return { ok: false, reason: "not-configured" };
  }

  const ip = rawIp.trim();
  if (ip !== rawIp || isIP(ip) === 0) {
    return { ok: false, reason: "invalid-ip" };
  }

  if (!/^\d{10,16}$/.test(rawTimestamp)) {
    return { ok: false, reason: "invalid-timestamp" };
  }

  const timestamp = Number(rawTimestamp);
  if (Math.abs(now - timestamp) > config.max_skew_ms) {
    return { ok: false, reason: "stale" };
  }

  if (!/^[0-9a-f]{64}$/i.test(rawSignature)) {
    return { ok: false, reason: "invalid-signature" };
  }

  const expected = Buffer.from(
    signClientIp(ip, timestamp, config.hmac_secret),
    "hex",
  );
  const received = Buffer.from(rawSignature, "hex");

  if (
    expected.length !== received.length ||
    !crypto.timingSafeEqual(expected, received)
  ) {
    return { ok: false, reason: "invalid-signature" };
  }

  return { ok: true, ip };
}

function socketClientIp(req: Request): string {
  const raw = req.socket.remoteAddress ?? "";
  const trimmed = raw.startsWith("::ffff:") ? raw.slice("::ffff:".length) : raw;
  return isIP(trimmed) !== 0 ? trimmed : "";
}

/**
 * Resolves the canonical client IP once per request. Only a valid HMAC-signed
 * header from a trusted frontend proxy is accepted. Anything else — including
 * a request that skipped Vercel or the frontend proxy and supplied its own
 * forwarding/platform headers — falls back to the TCP peer address, never to
 * spoofable `X-Forwarded-For` / `X-Real-IP` / `X-Vercel-Forwarded-For`.
 */
export function createResolveClientIp(
  config: IClientIpConfig,
): RequestHandler {
  return (req: Request, _res, next) => {
    if (req.clientIp !== undefined) {
      next();
      return;
    }

    const verified = verifySignedClientIp(req.headers, config);

    if (verified.ok) {
      req.clientIp = verified.ip;
      next();
      return;
    }

    if (verified.reason !== "absent") {
      logger.warn("Ignored invalid signed client IP header", {
        reason: verified.reason,
        requestId: req.requestId,
      });
    }

    req.clientIp = socketClientIp(req);
    next();
  };
}

export const trustedClientIpHeaders = [
  CLIENT_IP_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
] as const;
