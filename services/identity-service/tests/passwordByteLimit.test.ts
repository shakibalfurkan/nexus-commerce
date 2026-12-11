import { describe, it, expect } from "vitest";
import { AuthValidation } from "../src/modules/auth/auth.validation.js";

describe("password byte limit", () => {
  it("accepts 72 bytes and rejects 73 bytes (bcrypt truncation point)", () => {
    const seventyTwo = `Aa1!${"a".repeat(68)}`;
    expect(Buffer.byteLength(seventyTwo, "utf8")).toBe(72);
    expect(AuthValidation.passwordSchema.safeParse(seventyTwo).success).toBe(
      true,
    );

    const seventyThree = `${seventyTwo}a`;
    const result = AuthValidation.passwordSchema.safeParse(seventyThree);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toMatch(/72 bytes/);
    }
  });

  it("counts multibyte characters by byte length, not character count", () => {
    const multibyte = `Aa1!${"é".repeat(35)}`; // 39 chars, 74 bytes
    expect(Buffer.byteLength(multibyte, "utf8")).toBeGreaterThan(72);
    expect(AuthValidation.passwordSchema.safeParse(multibyte).success).toBe(
      false,
    );
  });
});
