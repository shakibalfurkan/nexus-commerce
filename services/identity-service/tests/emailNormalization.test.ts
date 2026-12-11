import { describe, it, expect } from "vitest";
import { emailField } from "../src/modules/users/profileFields.js";
import { AuthValidation } from "../src/modules/auth/auth.validation.js";

describe("email normalization", () => {
  it("trims and lowercases emails at the Zod boundary", () => {
    const parsed = emailField.parse("  Foo@Example.COM  ");
    expect(parsed).toBe("foo@example.com");
  });

  it("normalizes the email in auth request schemas", () => {
    const parsed = AuthValidation.loginValidationSchema.parse({
      body: { email: "  User@Example.COM ", password: "whatever" },
    });
    expect(parsed.body.email).toBe("user@example.com");
  });
});
