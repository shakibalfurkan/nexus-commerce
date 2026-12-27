import { describe, expect, it } from "vitest";
import { AuthApiError } from "@nexus/auth-client";
import {
  SELLER_ROLES,
  USER_ROLES,
  type UserResponse,
  type UserRole,
} from "@nexus/contracts";
import { decideGuestGuard, decideRoleGuard } from "../src/features/auth/guards";
import {
  loginSearchSchema,
  resetPasswordSearchSchema,
  restoreSearchSchema,
  verifyEmailSearchSchema,
} from "../src/features/auth/schemas";

function makeUser(role: UserRole[]): UserResponse {
  return {
    id: "user-1",
    email: "seller@example.com",
    name: "Seller One",
    avatar: null,
    role,
    emailVerifiedAt: "2026-01-01T00:00:00.000Z",
    termsAcceptedAt: "2026-01-01T00:00:00.000Z",
    marketingConsentAt: null,
    suspendedAt: null,
    suspensionReason: null,
    lastLoginAt: null,
    deletedAt: null,
    deletedBy: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("seller guard decisions", () => {
  it("waits while the session is loading", () => {
    expect(
      decideRoleGuard(
        { status: "loading", user: null, error: null },
        SELLER_ROLES,
      ),
    ).toEqual({ kind: "loading" });
  });

  it("allows a seller and denies another role", () => {
    const seller = makeUser([USER_ROLES.CUSTOMER, USER_ROLES.SELLER]);
    const admin = makeUser([USER_ROLES.ADMIN]);
    expect(
      decideRoleGuard(
        { status: "authenticated", user: seller, error: null },
        SELLER_ROLES,
      ),
    ).toEqual({ kind: "allow", user: seller });
    expect(
      decideRoleGuard(
        { status: "authenticated", user: admin, error: null },
        SELLER_ROLES,
      ),
    ).toEqual({ kind: "denied", user: admin });
  });

  it("shows the retry state when the session check fails", () => {
    const error = new AuthApiError({
      status: 503,
      message: "Service unavailable",
      fieldErrors: {},
    });
    expect(
      decideRoleGuard({ status: "error", user: null, error }, SELLER_ROLES),
    ).toEqual({ kind: "session-error", error });
  });

  it("redirects signed-out visitors to login", () => {
    expect(
      decideRoleGuard(
        { status: "unauthenticated", user: null, error: null },
        SELLER_ROLES,
      ),
    ).toEqual({ kind: "redirect-login" });
  });

  it("only redirects signed-in users away from guest pages", () => {
    const seller = makeUser([USER_ROLES.SELLER]);
    expect(decideGuestGuard({ status: "authenticated", user: seller })).toBe(
      "redirect-home",
    );
    expect(decideGuestGuard({ status: "unauthenticated", user: null })).toBe(
      "allow",
    );
    expect(decideGuestGuard({ status: "loading", user: null })).toBe("allow");
  });
});

describe("seller auth search schemas", () => {
  it("parses login banner query parameters", () => {
    const parsed = loginSearchSchema.parse({
      from: "become-seller",
      logout: "success",
      reset: "success",
      restored: "success",
    });
    expect(parsed).toEqual({
      from: "become-seller",
      logout: "success",
      reset: "success",
      restored: "success",
    });
    expect(loginSearchSchema.parse({ reset: 1 }).reset).toBe("1");
    expect(loginSearchSchema.parse({ logout: "" }).logout).toBeUndefined();
  });

  it("coerces link values and drops empty values", () => {
    expect(
      resetPasswordSearchSchema.parse({ resetToken: 123456 }).resetToken,
    ).toBe("123456");
    expect(resetPasswordSearchSchema.parse({}).resetToken).toBeUndefined();
    expect(resetPasswordSearchSchema.parse({ resetToken: "" }).resetToken).toBe(
      undefined,
    );
  });

  it("keeps the restore email and welcome flag", () => {
    expect(
      restoreSearchSchema.parse({ email: "seller@example.com" }).email,
    ).toBe("seller@example.com");
    expect(restoreSearchSchema.parse({}).email).toBeUndefined();
    expect(verifyEmailSearchSchema.parse({ welcome: 1 }).welcome).toBe("1");
    expect(verifyEmailSearchSchema.parse({ welcome: "1" }).welcome).toBe("1");
    expect(
      verifyEmailSearchSchema.parse({ welcome: "" }).welcome,
    ).toBeUndefined();
  });
});
