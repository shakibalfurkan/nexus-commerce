import { describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from "@nexus/errors";
import { authenticate, requireRole } from "../src/middlewares/auth.js";
import { requireIdempotencyKey } from "../src/middlewares/idempotencyKey.js";
import type { Request, Response } from "express";

const USER_ID = "11111111-1111-4111-8111-111111111111";

function token(overrides: Record<string, unknown> = {}, expiresIn = "5m") {
  return jwt.sign(
    {
      id: USER_ID,
      email: "customer@example.com",
      role: ["CUSTOMER"],
      activeRole: "CUSTOMER",
      surface: "customer-web",
      tokenType: "access",
      ...overrides,
    },
    "test-access-secret",
    { issuer: "nexus-identity", audience: "nexus-clients", expiresIn },
  );
}

function fakeReq(overrides: Record<string, unknown> = {}) {
  return {
    cookies: {},
    headers: {},
    params: {},
    ...overrides,
  } as unknown as Request;
}

const res = {} as Response;

describe("order-service auth middleware", () => {
  it("authenticates a cookie or Bearer access token and exposes the active role", () => {
    const next = vi.fn();
    const cookieReq = fakeReq({ cookies: { customer_access: token() } });
    authenticate(cookieReq, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(cookieReq.user).toEqual({
      id: USER_ID,
      email: "customer@example.com",
      role: "CUSTOMER",
    });

    const bearerReq = fakeReq({
      headers: {
        authorization: `Bearer ${token({
          activeRole: "SELLER",
          surface: "seller-web",
        })}`,
      },
    });
    authenticate(bearerReq, res, vi.fn());
    expect(bearerReq.user?.role).toBe("SELLER");
  });

  it("rejects missing, refresh-type, and expired tokens", () => {
    expect(() => authenticate(fakeReq(), res, vi.fn())).toThrow(
      UnauthorizedError,
    );
    expect(() =>
      authenticate(
        fakeReq({
          cookies: { customer_access: token({ tokenType: "refresh" }) },
        }),
        res,
        vi.fn(),
      ),
    ).toThrow(UnauthorizedError);
    expect(() =>
      authenticate(
        fakeReq({
          cookies: {
            customer_access: token({}, "-1s"),
          },
        }),
        res,
        vi.fn(),
      ),
    ).toThrow(UnauthorizedError);
  });

  it("enforces the active role", () => {
    const guard = requireRole("ADMIN", "SUPER_ADMIN");
    const allowed = vi.fn();
    guard(
      fakeReq({ user: { id: USER_ID, email: "a@b.c", role: "ADMIN" } }),
      res,
      allowed,
    );
    expect(allowed).toHaveBeenCalledOnce();

    const denied = fakeReq({
      user: { id: USER_ID, email: "a@b.c", role: "CUSTOMER" },
    });
    expect(() => guard(denied, res, vi.fn())).toThrow(ForbiddenError);
  });
});

describe("Idempotency-Key middleware", () => {
  it("requires a non-empty key no longer than 255 characters", () => {
    const missing = requireIdempotencyKey();
    expect(() => missing(fakeReq(), res, vi.fn())).toThrow(BadRequestError);
    expect(() =>
      missing(fakeReq({ headers: { "idempotency-key": "   " } }), res, vi.fn()),
    ).toThrow(BadRequestError);
    expect(() =>
      missing(
        fakeReq({ headers: { "idempotency-key": "x".repeat(256) } }),
        res,
        vi.fn(),
      ),
    ).toThrow(BadRequestError);
  });

  it("stores the trimmed key on the request", () => {
    const req = fakeReq({ headers: { "idempotency-key": "  key-123  " } });
    const next = vi.fn();
    requireIdempotencyKey()(req, res, next);
    expect(req.idempotencyKey).toBe("key-123");
    expect(next).toHaveBeenCalledOnce();
  });
});
