import { describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import { createAuthMiddleware } from "../src/authMiddleware.js";
import type { ITokenPayload } from "../src/tokenTypes.js";
import type { NextFunction, Request, Response } from "express";

const secret = "test-access-secret";
const { authenticate, requireRole } = createAuthMiddleware({
  accessTokenSecret: secret,
  issuer: "nexus-identity",
  audience: "nexus-clients",
});

const sign = (claims: Partial<ITokenPayload>) =>
  jwt.sign(
    {
      id: "user-1",
      email: "user@example.com",
      role: ["CUSTOMER", "SELLER"],
      tokenType: "access",
      ...claims,
    },
    secret,
    { expiresIn: "5m", issuer: "nexus-identity", audience: "nexus-clients" },
  );

function run(
  middleware: (req: Request, res: Response, next: NextFunction) => void,
  req: Record<string, unknown>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const next: NextFunction = (err?: unknown) => {
      if (err) reject(err);
      else resolve();
    };
    middleware(req as unknown as Request, {} as Response, next);
  });
}

describe("createAuthMiddleware", () => {
  it("sets req.user from the active role of a bearer token", async () => {
    const req = {
      headers: { authorization: `Bearer ${sign({ activeRole: "SELLER" })}` },
    };
    await run(authenticate, req);
    expect(req).toMatchObject({
      user: { id: "user-1", email: "user@example.com", role: "SELLER" },
    });
  });

  it("reads surface-scoped access cookies", async () => {
    const req = {
      headers: {},
      cookies: {
        customer_access: sign({
          activeRole: "CUSTOMER",
          surface: "customer-web",
        }),
      },
    };
    await run(authenticate, req);
    expect(req).toMatchObject({ user: { role: "CUSTOMER" } });

    const sellerReq = {
      headers: {},
      cookies: {
        seller_access: sign({
          activeRole: "SELLER",
          surface: "seller-web",
        }),
      },
    };
    await run(authenticate, sellerReq);
    expect(sellerReq).toMatchObject({ user: { role: "SELLER" } });
  });

  it("selects the cookie matching X-Client-Type when multiple surfaces share a host", async () => {
    const req = {
      headers: { "x-client-type": "admin-web" },
      cookies: {
        customer_access: sign({
          id: "customer-1",
          activeRole: "CUSTOMER",
          surface: "customer-web",
        }),
        seller_access: sign({
          id: "seller-1",
          activeRole: "SELLER",
          surface: "seller-web",
        }),
        admin_access: sign({
          id: "admin-1",
          activeRole: "ADMIN",
          surface: "admin-web",
        }),
      },
    };
    await run(authenticate, req);
    expect(req).toMatchObject({ user: { id: "admin-1", role: "ADMIN" } });
  });

  it("does not fall back to another surface's cookie when X-Client-Type is set", async () => {
    const req = {
      headers: { "x-client-type": "admin-web" },
      cookies: {
        seller_access: sign({
          id: "seller-1",
          activeRole: "SELLER",
          surface: "seller-web",
        }),
      },
    };
    await expect(run(authenticate, req)).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it("rejects a cookie whose token belongs to another surface", async () => {
    const req = {
      headers: {},
      cookies: {
        admin_access: sign({
          activeRole: "ADMIN",
          surface: "seller-web",
        }),
      },
    };
    await expect(run(authenticate, req)).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it("rejects a token without an active role", async () => {
    const req = { headers: { authorization: `Bearer ${sign({})}` } };
    await expect(run(authenticate, req)).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it("gates on the active role", async () => {
    const req = {
      headers: { authorization: `Bearer ${sign({ activeRole: "CUSTOMER" })}` },
    };
    await run(authenticate, req);

    await expect(run(requireRole("SELLER"), req)).rejects.toMatchObject({
      statusCode: 403,
    });
    await run(requireRole("CUSTOMER", "SELLER"), req);
  });
});
