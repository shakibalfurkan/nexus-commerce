import { describe, expect, it } from "vitest";
import { API_PATHS, CLIENT_TYPES, USER_ROLES } from "@nexus/contracts";
import { normalizeAxiosError, shouldSkipRefresh } from "../src/index";
import {
  signClientIpHeaders,
  normalizeClientIp,
  resolvePlatformClientIp,
} from "../src/server/gatewayProxy";
import { hasAllowedRole } from "../src/session";

describe("refresh policy", () => {
  it("skips refresh for public auth and session endpoints", () => {
    expect(shouldSkipRefresh(API_PATHS.sellers.login)).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.customers.refresh)).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.customers.logout)).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.sellers.refresh)).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.sellers.logout)).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.admins.refresh)).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.admins.logout)).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.admins.acceptInvite("tok"))).toBe(true);
    expect(shouldSkipRefresh(API_PATHS.admins.invite("tok"))).toBe(true);
  });

  it("allows refresh for authenticated reads and admin invite creation", () => {
    expect(shouldSkipRefresh(API_PATHS.users.me)).toBe(false);
    expect(shouldSkipRefresh(API_PATHS.users.verifyEmail)).toBe(false);
    expect(shouldSkipRefresh(API_PATHS.admins.invites)).toBe(false);
  });
});

describe("role helpers", () => {
  it("treats SUPER_ADMIN as an allowed admin role", () => {
    expect(
      hasAllowedRole(
        [USER_ROLES.SUPER_ADMIN],
        [USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN],
      ),
    ).toBe(true);
    expect(hasAllowedRole([USER_ROLES.CUSTOMER], [USER_ROLES.SELLER])).toBe(
      false,
    );
  });
});

describe("client IP forwarding", () => {
  it("normalizes mapped IPv4 and rejects hostnames", () => {
    expect(normalizeClientIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(normalizeClientIp("evil.example")).toBeNull();
    expect(
      resolvePlatformClientIp(
        {
          "x-real-ip": "203.0.113.9",
          "x-forwarded-for": "10.0.0.1",
        },
        { trustPlatformHeaders: true },
      ),
    ).toBe("203.0.113.9");
  });

  it("ignores platform IP headers unless running on Vercel", () => {
    expect(
      resolvePlatformClientIp(
        {
          "x-real-ip": "203.0.113.9",
          "x-forwarded-for": "203.0.113.9",
          "x-vercel-forwarded-for": "203.0.113.9",
        },
        { trustPlatformHeaders: false },
      ),
    ).toBeNull();
  });

  it("signs a stable HMAC message", () => {
    const headers = signClientIpHeaders(
      "203.0.113.9",
      "secret",
      1_800_000_000_000,
    );
    expect(headers["x-nexus-client-ip"]).toBe("203.0.113.9");
    expect(headers["x-nexus-client-ip-timestamp"]).toBe("1800000000000");
    expect(headers["x-nexus-client-ip-signature"]).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("auth client surface", () => {
  it("exposes the three surface identifiers", () => {
    expect(Object.values(CLIENT_TYPES)).toEqual([
      "customer-web",
      "seller-web",
      "admin-web",
    ]);
  });

  it("normalizes network failures as transient status 0 errors", () => {
    const error = normalizeAxiosError(new Error("offline"));
    expect(error.status).toBe(0);
    expect(error.code).toBe("UNKNOWN_ERROR");
  });
});
