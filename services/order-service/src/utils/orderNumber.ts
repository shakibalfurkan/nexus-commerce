import crypto from "crypto";

/**
 * Customer-facing order numbers: `NX-YYYYMMDD-XXXXXXXX` (date + 8 uppercase
 * hex chars from CSPRNG). The DB unique index is the final collision guard;
 * the timestamp/date is only for human support reference.
 */
export function generateOrderNumber(now = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, "");
  const random = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `NX-${date}-${random}`;
}
