/**
 * Explicit Origin check for any future mutating Route Handler. Current
 * customer-web mutations are Next.js Server Actions, which Next.js itself
 * rejects cross-origin before invoking the action; this helper is exported and
 * tested so adding a mutating BFF handler cannot omit the check.
 */
export function isSameOriginRequest(request: {
  url: string;
  headers: { get(name: string): string | null };
}): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function hasCrossSiteFetch(request: {
  headers: { get(name: string): string | null };
}): boolean {
  return request.headers.get("sec-fetch-site")?.toLowerCase() === "cross-site";
}

export function assertSameOriginRequest(request: {
  url: string;
  headers: { get(name: string): string | null };
}): boolean {
  return isSameOriginRequest(request) && !hasCrossSiteFetch(request);
}
