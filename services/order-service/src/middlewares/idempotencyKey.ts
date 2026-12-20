import type { Request, Response, NextFunction } from "express";
import { BadRequestError } from "@nexus/errors";

const MAX_KEY_LENGTH = 255;

/**
 * Requires an explicit `Idempotency-Key` header on checkout and admin refund.
 * The raw key is used only to derive a SHA-256 key hash at rest; it is never
 * logged. `/orders/:id/pay` deliberately has no idempotency requirement.
 */
export function requireIdempotencyKey() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.headers["idempotency-key"];
    const value = Array.isArray(header) ? header[0] : header;

    if (typeof value !== "string" || value.trim().length === 0) {
      throw new BadRequestError(
        "Idempotency-Key header is required",
        "Idempotency-Key",
      );
    }
    const trimmed = value.trim();
    if (trimmed.length > MAX_KEY_LENGTH) {
      throw new BadRequestError(
        `Idempotency-Key must be at most ${MAX_KEY_LENGTH} characters`,
        "Idempotency-Key",
      );
    }
    req.idempotencyKey = trimmed;
    next();
  };
}
