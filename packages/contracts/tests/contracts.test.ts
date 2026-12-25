import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  parseErrorEnvelope,
  registerPayloadSchema,
  registrationSchema,
  resetPasswordFormSchema,
  safeNextPath,
  validationErrorFromZod,
} from "../src/index";

describe("contracts schemas", () => {
  it("normalizes email and accepts a strong matching registration", () => {
    const result = registrationSchema.parse({
      name: " Ada Lovelace ",
      email: " ADA@Example.COM ",
      password: "Str0ngPassword!",
      confirmPassword: "Str0ngPassword!",
      acceptTerms: true,
      marketingOptIn: false,
    });

    expect(result.name).toBe("Ada Lovelace");
    expect(result.email).toBe("ada@example.com");
  });

  it("rejects weak passwords, mismatches and unaccepted terms", () => {
    const base = {
      name: "Ada",
      email: "ada@example.com",
      password: "Str0ngPassword!",
      confirmPassword: "Str0ngPassword!",
      acceptTerms: true,
    };

    expect(registrationSchema.safeParse({ ...base, password: "weak" }).success).toBe(false);
    expect(registrationSchema.safeParse({ ...base, acceptTerms: false }).success).toBe(false);
    expect(
      registrationSchema.safeParse({
        ...base,
        confirmPassword: "Different1!",
      }).success,
    ).toBe(false);
  });

  it("validates reset password confirmation and token presence", () => {
    expect(
      resetPasswordFormSchema.safeParse({
        resetToken: "token",
        newPassword: "Str0ngPassword!",
        confirmPassword: "Str0ngPassword!",
      }).success,
    ).toBe(true);
    expect(
      resetPasswordFormSchema.safeParse({
        resetToken: "",
        newPassword: "Str0ngPassword!",
        confirmPassword: "Str0ngPassword!",
      }).success,
    ).toBe(false);
  });
});

describe("backend error parsing", () => {
  const base = {
    success: false,
    errorType: "ValidationError",
    timestamp: "2026-01-01T00:00:00.000Z",
  };

  it.each([
    [ERROR_CODES.EMAIL_NOT_VERIFIED, { field: "EMAIL_NOT_VERIFIED", message: "Verify your email" }],
    [ERROR_CODES.NO_SELLER_ROLE, { field: "NO_SELLER_ROLE", message: "No seller role" }],
    [ERROR_CODES.NO_CUSTOMER_PROFILE, { field: "NO_CUSTOMER_PROFILE", message: "No customer profile" }],
    [ERROR_CODES.ACCOUNT_DELETED, { field: "application", message: "ACCOUNT_DELETED" }],
    [ERROR_CODES.INVITE_EXPIRED, { field: "INVITE_EXPIRED", message: "Expired invite" }],
  ])("maps %s from the envelope", (expectedCode, source) => {
    const parsed = parseErrorEnvelope(400, {
      ...base,
      message: "Request failed",
      errors: [source],
    });

    expect(parsed.code).toBe(expectedCode);
    expect(parsed.fieldErrors).toEqual({});
  });

  it("maps field validation errors without treating a field name as a code", () => {
    const parsed = parseErrorEnvelope(400, {
      ...base,
      message: "Validation failed",
      errors: [
        { field: "email", message: "Invalid email address", code: "invalid_format" },
        { field: "password", message: "Password is required", code: "too_small" },
      ],
    });

    expect(parsed.fieldErrors).toEqual({
      email: "Invalid email address",
      password: "Password is required",
    });
    expect(parsed.code).toBeUndefined();
    expect(parsed.message).toBe("Validation failed");
  });

  it("converts Zod issues into field errors", () => {
    const parsed = registrationSchema.safeParse({
      name: "",
      email: "not-an-email",
      password: "short",
      confirmPassword: "",
      acceptTerms: false,
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const normalized = validationErrorFromZod(parsed.error);
    expect(normalized.code).toBe("VALIDATION_ERROR");
    expect(normalized.fieldErrors.email).toBe("Invalid email address");
    expect(normalized.fieldErrors.name).toBe("Name is required");
  });

  it("maps account suspension messages and generic 401s", () => {
    const suspended = parseErrorEnvelope(401, {
      ...base,
      message: "ACCOUNT_SUSPENDED",
      errors: [{ field: "application", message: "ACCOUNT_SUSPENDED" }],
    });
    expect(suspended.code).toBe("ACCOUNT_SUSPENDED");

    const invalid = parseErrorEnvelope(401, {
      ...base,
      message: "Invalid email or password",
      errors: [{ field: "application", message: "Invalid email or password" }],
    });
    expect(invalid.code).toBeUndefined();
    expect(invalid.message).toBe("Invalid email or password");
  });
});

describe("safeNextPath", () => {
  it("accepts relative same-origin paths", () => {
    expect(safeNextPath("/account?tab=profile#top")).toBe(
      "/account?tab=profile#top",
    );
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/%2f%2fevil.example",
    "/%5cevil.example",
    "/..//evil.example",
    "/account/..//evil.example",
    "/%2e%2e//evil.example",
    "javascript:alert(1)",
    "",
  ])("rejects unsafe redirect %s", (value) => {
    expect(safeNextPath(value)).toBe("/");
  });

  it("keeps registration confirmation in the wire payload", () => {
    const payload = registerPayloadSchema.parse({
      name: "Ada",
      email: "ada@example.com",
      password: "Str0ngPassword!",
      confirmPassword: "Str0ngPassword!",
      acceptTerms: true,
      marketingOptIn: false,
    });
    expect(payload.confirmPassword).toBe("Str0ngPassword!");
    expect(payload.acceptTerms).toBe(true);
  });
});
