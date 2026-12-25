import { AUTH_COOKIE_NAMES } from "@nexus/contracts";

export const ACCESS_COOKIE = AUTH_COOKIE_NAMES.CUSTOMER_ACCESS;
export const REFRESH_COOKIE = AUTH_COOKIE_NAMES.CUSTOMER_REFRESH;

export const ACCESS_TTL_FALLBACK_SECONDS = 15 * 60;
export const REFRESH_TTL_FALLBACK_SECONDS = 7 * 24 * 60 * 60;
export const REFRESH_THRESHOLD_MS = 60 * 1000;

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

export function decodeJwtExpirySeconds(
  token: string | undefined,
): number | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as { exp?: unknown };
    return typeof payload.exp === "number" && Number.isFinite(payload.exp)
      ? payload.exp
      : null;
  } catch {
    return null;
  }
}

export function isAccessTokenNearExpiry(
  token: string | undefined,
  nowMs: number = Date.now(),
): boolean {
  const exp = decodeJwtExpirySeconds(token);
  if (!exp) return true;
  return exp * 1000 - nowMs <= REFRESH_THRESHOLD_MS;
}

export function isAccessTokenUsable(
  token: string | undefined,
  nowMs: number = Date.now(),
): boolean {
  const exp = decodeJwtExpirySeconds(token);
  return exp !== null && exp * 1000 > nowMs;
}

export function cookieMaxAgeSeconds(
  token: string,
  fallbackSeconds: number,
  nowMs: number = Date.now(),
): number {
  const exp = decodeJwtExpirySeconds(token);
  if (!exp) return fallbackSeconds;
  return Math.max(0, Math.floor((exp * 1000 - nowMs) / 1000));
}

export function tokenCookieOptions(
  token: string,
  fallbackSeconds: number,
  nowMs: number = Date.now(),
) {
  const production = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: production,
    path: "/",
    maxAge: cookieMaxAgeSeconds(token, fallbackSeconds, nowMs),
    priority: "high" as const,
  };
}
