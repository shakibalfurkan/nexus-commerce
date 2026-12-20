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

  it("reads the accessToken cookie", async () => {
    const req = {
      headers: {},
      cookies: { accessToken: sign({ activeRole: "CUSTOMER" }) },
    };
    await run(authenticate, req);
    expect(req).toMatchObject({ user: { role: "CUSTOMER" } });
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
