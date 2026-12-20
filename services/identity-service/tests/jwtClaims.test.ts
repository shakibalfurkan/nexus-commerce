import { describe, it, expect, vi } from "vitest";

vi.mock("../src/config/index.js", () => ({
  default: {
    jwt: {
      issuer: "nexus-identity",
      audience: "nexus-clients",
      access_token_secret: "access-secret",
      access_token_expires_in: "15m",
      refresh_token_secret: "refresh-secret",
      refresh_token_expires_in: "7d",
      password_reset_token_secret: "reset-secret",
      password_reset_token_expires_in: "15m",
    },
    node_env: "test",
    serviceName: "identity-service",
  },
}));

import jwt from "jsonwebtoken";
import { generateToken } from "../src/utils/token/generateToken.js";
import { verifyToken } from "@nexus/service-kit";
import { UserRoles } from "../src/generated/prisma/enums.js";

const payload = {
  id: "u1",
  email: "user@example.com",
  role: [UserRoles.CUSTOMER],
  tokenType: "access" as const,
};

describe("JWT issuer and audience", () => {
  it("signs tokens with iss/aud and verifies them", () => {
    const token = generateToken(payload, "access-secret", "15m");
    const decoded = jwt.decode(token) as { iss?: string; aud?: string };

    expect(decoded.iss).toBe("nexus-identity");
    expect(decoded.aud).toBe("nexus-clients");
    expect(
      verifyToken(token, "access-secret", "access", {
        issuer: "nexus-identity",
        audience: "nexus-clients",
      }).id,
    ).toBe("u1");
  });

  it("rejects a token minted for a different audience", () => {
    const foreign = jwt.sign(payload, "access-secret", {
      expiresIn: "15m",
      issuer: "nexus-identity",
      audience: "some-other-service",
    });

    expect(() =>
      verifyToken(foreign, "access-secret", "access", {
        issuer: "nexus-identity",
        audience: "nexus-clients",
      }),
    ).toThrow();
  });
});
