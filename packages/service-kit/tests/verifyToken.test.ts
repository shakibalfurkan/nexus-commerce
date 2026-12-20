import { describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import { verifyToken } from "../src/verifyToken.js";
import type { ITokenPayload } from "../src/tokenTypes.js";

const secret = "test-access-secret";
const issuer = "nexus-identity";
const audience = "nexus-clients";

const payload: ITokenPayload = {
  id: "user-1",
  email: "user@example.com",
  role: ["CUSTOMER"],
  activeRole: "CUSTOMER",
  tokenType: "access",
};

const sign = (claims: Partial<ITokenPayload> = {}, options: jwt.SignOptions = {}) =>
  jwt.sign({ ...payload, ...claims }, secret, {
    expiresIn: "5m",
    issuer,
    audience,
    ...options,
  });

describe("verifyToken", () => {
  it("returns the decoded payload for a valid token", () => {
    const decoded = verifyToken(sign(), secret, "access", { issuer, audience });
    expect(decoded.id).toBe("user-1");
    expect(decoded.activeRole).toBe("CUSTOMER");
    expect(decoded.tokenType).toBe("access");
  });

  it("rejects a wrong token type with 401", () => {
    const token = sign({ tokenType: "refresh" });
    expect(() =>
      verifyToken(token, secret, "access", { issuer, audience }),
    ).toThrowError(
      expect.objectContaining({ statusCode: 401 }),
    );
  });

  it("rejects an invalid signature with 401", () => {
    expect(() =>
      verifyToken(sign(), "wrong-secret", "access", { issuer, audience }),
    ).toThrowError(expect.objectContaining({ statusCode: 401 }));
  });

  it("rejects a wrong issuer", () => {
    const token = sign();
    expect(() =>
      verifyToken(token, secret, "access", { issuer: "other", audience }),
    ).toThrowError(expect.objectContaining({ statusCode: 401 }));
  });

  it("rejects an empty token", () => {
    expect(() =>
      verifyToken("", secret, "access", { issuer, audience }),
    ).toThrowError(expect.objectContaining({ statusCode: 401 }));
  });
});
