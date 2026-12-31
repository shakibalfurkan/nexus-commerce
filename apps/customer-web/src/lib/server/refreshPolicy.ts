import { isAccessTokenNearExpiry } from "./sessionTokens";

export interface RefreshDecisionInput {
  accessToken?: string | undefined;
  refreshToken?: string | undefined;
  nowMs?: number | undefined;
}

/**
 * Refresh only when a refresh cookie exists and the access token is expired,
 * malformed, or within the near-expiry threshold. Never refresh anonymously.
 */
export function shouldAttemptRefresh(input: RefreshDecisionInput): boolean {
  if (!input.refreshToken) return false;
  return isAccessTokenNearExpiry(input.accessToken, input.nowMs);
}

/**
 * Only a 401 from the refresh endpoint invalidates the browser session.
 * Transient failures (network, 429, 5xx) and the retryable 409 race keep the
 * cookies so a blip never signs the user out.
 */
export function refreshFailureDisposition(
  status: number | null,
): "clear-session" | "keep-session" {
  return status === 401 ? "clear-session" : "keep-session";
}

export const PUBLIC_AUTH_PATHS = [
  "/",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/restore",
] as const;

export function isPublicAuthPath(pathname: string): boolean {
  return PUBLIC_AUTH_PATHS.some(
    (path) =>
      pathname === path || (path !== "/" && pathname.startsWith(`${path}/`)),
  );
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export type UnauthenticatedResponseKind = "api" | "continue" | "redirect";

export function unauthenticatedResponseKind(
  pathname: string,
): UnauthenticatedResponseKind {
  if (isApiPath(pathname)) return "api";
  if (isPublicAuthPath(pathname)) return "continue";
  return "redirect";
}

/**
 * Middleware should only stamp `no-store` on API/private responses. Public
 * storefront and public auth pages are already covered by next.config.ts
 * headers where needed, and storefront pages must stay cacheable.
 */
export function shouldMarkMiddlewareNoStore(pathname: string): boolean {
  return unauthenticatedResponseKind(pathname) !== "continue";
}

export function loginPathFor(nextPath: string): string {
  return `/login?next=${encodeURIComponent(nextPath)}`;
}
