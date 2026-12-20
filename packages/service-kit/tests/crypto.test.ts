import { describe, expect, it } from "vitest";
import {
  hashSha256Hex,
  hmacSha256Hex,
  safeEqualHex,
} from "../src/crypto.js";

describe("crypto helpers", () => {
  it("hashes sha256 to hex", () => {
    expect(hashSha256Hex("hello")).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
  });

  it("produces a stable hmac-sha256 digest", () => {
    const a = hmacSha256Hex("payload", "secret");
    const b = hmacSha256Hex("payload", "secret");
    expect(a).toBe(b);
    expect(a).not.toBe(hmacSha256Hex("payload", "other-secret"));
  });

  it("compares hex digests in constant time without throwing on length mismatch", () => {
    const digest = hmacSha256Hex("payload", "secret");
    expect(safeEqualHex(digest, digest)).toBe(true);
    expect(safeEqualHex(digest, hmacSha256Hex("other", "secret"))).toBe(false);
    expect(safeEqualHex("ab", "abcd")).toBe(false);
  });
});
