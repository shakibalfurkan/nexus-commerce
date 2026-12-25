const MAX_NEXT_LENGTH = 2048;

/**
 * Accepts only same-origin relative paths for `?next=`. Rejects absolute URLs,
 * protocol-relative URLs, backslashes, control characters, encoded bypasses,
 * and anything that browsers could interpret as another origin.
 */
export function safeNextPath(
  raw: string | null | undefined,
  fallback = "/",
): string {
  if (typeof raw !== "string") return fallback;
  if (!raw || raw.length > MAX_NEXT_LENGTH) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;

  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return fallback;
  }

  if (
    decoded.startsWith("//") ||
    decoded.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(decoded)
  ) {
    return fallback;
  }

  try {
    const base = "https://nexus.invalid";
    const resolved = new URL(raw, base);
    if (resolved.origin !== base) return fallback;
    // Path normalization can collapse dot-segments into a protocol-relative
    // `//host` path (for example `/..//evil.example`), which a browser/router
    // could interpret as another origin. Reject the normalized result too.
    if (!resolved.pathname.startsWith("/") || resolved.pathname.startsWith("//")) {
      return fallback;
    }
    if (resolved.pathname.includes("\\")) return fallback;
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}
