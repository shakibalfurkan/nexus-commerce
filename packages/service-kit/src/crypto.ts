import crypto from "crypto";

/**
 * Crypto primitives shared by every service so hashes, HMACs and
 * constant-time comparisons use the same algorithms.
 */

export function hashSha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hmacSha256Hex(value: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}

/** Constant-time comparison of two hex-encoded digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, "hex");
  const bBuf = Buffer.from(b, "hex");
  return aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
}
