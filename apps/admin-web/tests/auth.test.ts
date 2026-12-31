import { describe, expect, it } from "vitest";
import { AuthApiError } from "@nexus/auth-client";
import {
  ADMIN_ROLES,
  USER_ROLES,
  type UserResponse,
  type UserRole,
} from "@nexus/contracts";
import { decideGuestGuard, decideRoleGuard } from "../src/features/auth/guards";
import {
  acceptInviteSearchSchema,
  loginSearchSchema,
  resetPasswordSearchSchema,
  restoreSearchSchema,
  verifyEmailSearchSchema,
} from "../src/features/auth/schemas";

function makeUser(role: UserRole[]): UserResponse {
  return {
    id: "user-1",
    email: "admin@example.com",
    name: "Admin One",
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

describe("admin guard decisions", () => {
  it("waits while the session is loading", () => {
    expect(
      decideRoleGuard(
        { status: "loading", user: null, error: null },
        ADMIN_ROLES,
      ),
    ).toEqual({ kind: "loading" });
  });

  it("allows admins and super admins, and denies other roles", () => {
    const admin = makeUser([USER_ROLES.ADMIN]);
    const superAdmin = makeUser([USER_ROLES.SUPER_ADMIN]);
    const seller = makeUser([USER_ROLES.SELLER]);
    expect(
      decideRoleGuard(
        { status: "authenticated", user: admin, error: null },
        ADMIN_ROLES,
      ),
    ).toEqual({ kind: "allow", user: admin });
    expect(
      decideRoleGuard(
        { status: "authenticated", user: superAdmin, error: null },
        ADMIN_ROLES,
      ),
    ).toEqual({ kind: "allow", user: superAdmin });
    expect(
      decideRoleGuard(
        { status: "authenticated", user: seller, error: null },
        ADMIN_ROLES,
      ),
    ).toEqual({ kind: "denied", user: seller });
  });

  it("shows the retry state when the session check fails", () => {
    const error = new AuthApiError({
      status: 503,
      message: "Service unavailable",
      fieldErrors: {},
    });
    expect(
      decideRoleGuard({ status: "error", user: null, error }, ADMIN_ROLES),
    ).toEqual({ kind: "session-error", error });
  });

  it("redirects signed-out visitors to login", () => {
    expect(
      decideRoleGuard(
        { status: "unauthenticated", user: null, error: null },
        ADMIN_ROLES,
      ),
    ).toEqual({ kind: "redirect-login" });
  });

  it("only redirects signed-in users away from guest pages", () => {
    const admin = makeUser([USER_ROLES.ADMIN]);
    expect(decideGuestGuard({ status: "authenticated", user: admin })).toBe(
      "redirect-home",
    );
    expect(decideGuestGuard({ status: "unauthenticated", user: null })).toBe(
      "allow",
    );
    expect(decideGuestGuard({ status: "loading", user: null })).toBe("allow");
  });
});

describe("admin auth search schemas", () => {
  it("parses login banner query parameters", () => {
    const parsed = loginSearchSchema.parse({
      from: "invite",
      invited: "success",
      logout: "success",
      reset: "success",
      restored: "success",
    });
    expect(parsed).toEqual({
      from: "invite",
      invited: "success",
      logout: "success",
      reset: "success",
      restored: "success",
    });
    expect(loginSearchSchema.parse({ invited: 1 }).invited).toBe("1");
    expect(loginSearchSchema.parse({ logout: "" }).logout).toBeUndefined();
  });

  it("keeps the invite token when present and drops empty values", () => {
    expect(
      acceptInviteSearchSchema.parse({ token: "invite-token" }).token,
    ).toBe("invite-token");
    expect(acceptInviteSearchSchema.parse({ token: 123456 }).token).toBe(
      "123456",
    );
    expect(acceptInviteSearchSchema.parse({}).token).toBeUndefined();
    expect(acceptInviteSearchSchema.parse({ token: "" }).token).toBeUndefined();
  });

  it("coerces reset tokens and drops empty values", () => {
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
      restoreSearchSchema.parse({ email: "admin@example.com" }).email,
    ).toBe("admin@example.com");
    expect(restoreSearchSchema.parse({}).email).toBeUndefined();
    expect(verifyEmailSearchSchema.parse({ welcome: 1 }).welcome).toBe("1");
    expect(verifyEmailSearchSchema.parse({ welcome: "1" }).welcome).toBe("1");
    expect(
      verifyEmailSearchSchema.parse({ welcome: "" }).welcome,
    ).toBeUndefined();
  });
});
