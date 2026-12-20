import type { NextFunction, Request, Response } from "express";

// Deliberately no `g` flag: `.test()` on a shared global regex advances
// `lastIndex`, so alternating calls could skip a malicious payload.
const DANGEROUS_PATTERNS = [
  /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/i,
  /javascript:/i,
  /on\w+\s*=/i,
  /data:text\/html/i,
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string") {
    for (const pattern of DANGEROUS_PATTERNS) {
      if (pattern.test(value)) {
        return escapeHtml(value);
      }
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      sanitized[key] = sanitizeValue(val);
    }
    return sanitized;
  }
  return value;
}

/**
 * Escapes HTML-like payloads in parsed JSON bodies. Express 5 `req.query` is
 * read-only, so query input is bounded by route Zod schemas instead; the raw
 * Stripe webhook route is mounted before JSON parsing so it never reaches this
 * middleware.
 */
export function sanitizationMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body) as Record<string, unknown>;
  }
  next();
}
