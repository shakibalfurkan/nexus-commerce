import { describe, expect, it } from "vitest";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  cookieMaxAgeSeconds,
  decodeJwtExpirySeconds,
  isAccessTokenNearExpiry,
  isAccessTokenUsable,
  tokenCookieOptions,
} from "../src/lib/server/sessionTokens";
import {
  isPublicAuthPath,
  loginPathFor,
  PUBLIC_AUTH_PATHS,
  refreshFailureDisposition,
  shouldAttemptRefresh,
  shouldMarkMiddlewareNoStore,
  unauthenticatedResponseKind,
} from "../src/lib/server/refreshPolicy";
import {
  assertSameOriginRequest,
  hasCrossSiteFetch,
  isSameOriginRequest,
} from "../src/lib/server/sameOrigin";
import {
  firstSearchParam,
  hasSearchFlag,
} from "../src/lib/searchParams";
import {
  normalizeClientIp,
  resolveRequestClientIp,
  signClientIpHeaders,
  signedClientIpHeadersFromHeaders,
} from "../src/lib/server/clientIpCore";
import { safeNextPath } from "@nexus/contracts";

function fakeJwt(expSeconds: number): string {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode({ exp: expSeconds })}.sig`;
}

const NOW_MS = 1_800_000_000_000;

describe("customer-web cookie helpers", () => {
  it("uses the canonical backend cookie names and httpOnly Lax attributes", () => {
    expect(ACCESS_COOKIE).toBe("customer_access");
    expect(REFRESH_COOKIE).toBe("customer_refresh");
    const expiry = Math.floor(NOW_MS / 1000) + 900;
    const options = tokenCookieOptions(fakeJwt(expiry), 900, NOW_MS);
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe("lax");
    expect(options.path).toBe("/");
    expect(options.maxAge).toBe(900);
    expect(options.priority).toBe("high");
  });

  it("derives cookie maxAge from the token expiry and falls back safely", () => {
    expect(decodeJwtExpirySeconds(fakeJwt(1000))).toBe(1000);
    expect(decodeJwtExpirySeconds("not-a-jwt")).toBeNull();
    expect(cookieMaxAgeSeconds(fakeJwt(Math.floor(NOW_MS / 1000) + 60), 300, NOW_MS)).toBe(60);
    expect(cookieMaxAgeSeconds("opaque", 300, NOW_MS)).toBe(300);
    expect(cookieMaxAgeSeconds(fakeJwt(1), 300, NOW_MS)).toBe(0);
  });

  it("marks malformed or expired access tokens unusable and refreshable", () => {
    expect(isAccessTokenUsable(fakeJwt(Math.floor(NOW_MS / 1000) + 60), NOW_MS)).toBe(true);
    expect(isAccessTokenUsable(fakeJwt(Math.floor(NOW_MS / 1000) - 1), NOW_MS)).toBe(false);
    expect(isAccessTokenUsable("broken", NOW_MS)).toBe(false);
    expect(isAccessTokenNearExpiry(fakeJwt(Math.floor(NOW_MS / 1000) + 30), NOW_MS)).toBe(true);
    expect(isAccessTokenNearExpiry(fakeJwt(Math.floor(NOW_MS / 1000) + 600), NOW_MS)).toBe(false);
  });
});

describe("customer-web refresh decisions", () => {
  const validAccess = fakeJwt(Math.floor(NOW_MS / 1000) + 600);
  const expiringAccess = fakeJwt(Math.floor(NOW_MS / 1000) + 10);

  it("refreshes only with a refresh cookie when the access token is near expiry", () => {
    expect(shouldAttemptRefresh({ accessToken: expiringAccess, refreshToken: "r", nowMs: NOW_MS })).toBe(true);
    expect(shouldAttemptRefresh({ accessToken: "missing", refreshToken: "r", nowMs: NOW_MS })).toBe(true);
    expect(shouldAttemptRefresh({ accessToken: validAccess, refreshToken: "r", nowMs: NOW_MS })).toBe(false);
    expect(shouldAttemptRefresh({ accessToken: expiringAccess, nowMs: NOW_MS })).toBe(false);
  });

  it("clears cookies only on a real 401 refresh rejection", () => {
    expect(refreshFailureDisposition(401)).toBe("clear-session");
    expect(refreshFailureDisposition(409)).toBe("keep-session");
    expect(refreshFailureDisposition(429)).toBe("keep-session");
    expect(refreshFailureDisposition(500)).toBe("keep-session");
    expect(refreshFailureDisposition(null)).toBe("keep-session");
  });

  it("routes unauthenticated API, public and private paths correctly", () => {
    expect(PUBLIC_AUTH_PATHS).toContain("/login");
    expect(isPublicAuthPath("/login")).toBe(true);
    expect(isPublicAuthPath("/login/extra")).toBe(true);
    expect(isPublicAuthPath("/account")).toBe(false);
    expect(unauthenticatedResponseKind("/api/auth/me")).toBe("api");
    expect(unauthenticatedResponseKind("/login")).toBe("continue");
    expect(unauthenticatedResponseKind("/account")).toBe("redirect");
    expect(loginPathFor("/account?tab=x")).toBe(
      "/login?next=%2Faccount%3Ftab%3Dx",
    );
  });

  it("keeps public storefront pages cacheable in middleware", () => {
    expect(shouldMarkMiddlewareNoStore("/")).toBe(false);
    expect(shouldMarkMiddlewareNoStore("/login")).toBe(false);
    expect(shouldMarkMiddlewareNoStore("/account")).toBe(true);
    expect(shouldMarkMiddlewareNoStore("/api/auth/me")).toBe(true);
  });
});

describe("customer-web same-origin and search param helpers", () => {
  it("allows only matching Origin without cross-site fetch", () => {
    expect(
      isSameOriginRequest({
        url: "http://localhost:3000/api/auth/me",
        headers: { get: (name) => (name === "origin" ? "http://localhost:3000" : null) },
      }),
    ).toBe(true);
    expect(
      isSameOriginRequest({
        url: "http://localhost:3000/api/auth/me",
        headers: { get: (name) => (name === "origin" ? "http://evil.example" : null) },
      }),
    ).toBe(false);
    expect(
      hasCrossSiteFetch({
        headers: { get: (name) => (name === "sec-fetch-site" ? "cross-site" : null) },
      }),
    ).toBe(true);
    expect(
      assertSameOriginRequest({
        url: "http://localhost:3000/api/auth/me",
        headers: { get: (name) => (name === "origin" ? "http://localhost:3000" : "cross-site") },
      }),
    ).toBe(false);
  });

  it("reads first query values and success flags safely", () => {
    expect(firstSearchParam(["one", "two"])).toBe("one");
    expect(firstSearchParam(undefined)).toBeUndefined();
    expect(hasSearchFlag({ reset: "success" }, "reset")).toBe(true);
    expect(hasSearchFlag({ reset: "1" }, "reset")).toBe(true);
    expect(hasSearchFlag({ reset: "no" }, "reset")).toBe(false);
  });
});

describe("customer-web signed client IP", () => {
  it("resolves platform IP headers in trust order and normalizes mapped IPs", () => {
    expect(normalizeClientIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(
      resolveRequestClientIp(
        {
          get: (name) =>
            name === "x-real-ip"
              ? "203.0.113.10"
              : name === "x-forwarded-for"
                ? "198.51.100.7"
                : null,
        },
        { trustPlatformHeaders: true },
      ),
    ).toBe("203.0.113.10");

    expect(
      resolveRequestClientIp(
        { get: (name) => (name === "x-real-ip" ? "203.0.113.10" : null) },
        { trustPlatformHeaders: false },
      ),
    ).toBeNull();
  });

  it("signs the exact gateway HMAC contract with server-side secret", () => {
    const headers = signedClientIpHeadersFromHeaders(
      { get: (name) => (name === "x-real-ip" ? "203.0.113.9" : null) },
      "secret",
      NOW_MS,
      { trustPlatformHeaders: true },
    );
    const expected = signClientIpHeaders("203.0.113.9", "secret", NOW_MS);
    expect(headers).toEqual(expected);
    expect(headers["x-nexus-client-ip-signature"]).toMatch(/^[0-9a-f]{64}$/);
    expect(
      signedClientIpHeadersFromHeaders(
        { get: () => null },
        "secret",
        NOW_MS,
        { trustPlatformHeaders: true },
      ),
    ).toEqual({});
    expect(
      signedClientIpHeadersFromHeaders(
        { get: (name) => (name === "x-real-ip" ? "203.0.113.9" : null) },
        "secret",
        NOW_MS,
        { trustPlatformHeaders: false },
      ),
    ).toEqual({});
  });
});

describe("customer-web next path safety", () => {
  it("only accepts relative same-origin paths", () => {
    expect(safeNextPath("/account/orders?page=2")).toBe("/account/orders?page=2");
    expect(safeNextPath("https://evil.example/account")).toBe("/");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
  });
});
