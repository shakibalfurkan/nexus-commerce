import { describe, it, expect, vi, beforeEach } from "vitest";
import jwt from "jsonwebtoken";
import { ABSOLUTE_SESSION_TTL_SECONDS } from "../src/constant/session.js";

const { redisMock } = vi.hoisted(() => ({
  redisMock: {
    set: vi.fn(),
    get: vi.fn(),
    eval: vi.fn(),
    del: vi.fn(),
    scan: vi.fn(),
  },
}));

vi.mock("../src/lib/redis.js", () => ({ redis: redisMock }));
vi.mock("../src/config/index.js", () => ({
  default: {
    jwt: {
      issuer: "nexus-identity",
      audience: "nexus-clients",
      refresh_token_secret: "refresh-secret",
      refresh_token_expires_in: "7d",
    },
    node_env: "test",
    serviceName: "identity-service",
  },
}));
vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { revokeRefreshToken, rotateRefreshToken } from "../src/repositories/refreshToken.js";
import { UserRoles } from "../src/generated/prisma/enums.js";

const payload = {
  id: "u1",
  email: "user@example.com",
  role: [UserRoles.CUSTOMER],
  activeRole: UserRoles.CUSTOMER,
  surface: "customer-web" as const,
};

describe("absolute session lifetime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisMock.eval.mockResolvedValue(1);
  });

  it("refuses to rotate a family older than the absolute lifetime", async () => {
    const familyCreatedAt =
      Date.now() - (ABSOLUTE_SESSION_TTL_SECONDS + 60) * 1000;

    const result = await rotateRefreshToken(
      "u1",
      "fam-1",
      "old-hash",
      payload,
      familyCreatedAt,
    );

    expect(result).toBeNull();
    expect(redisMock.eval).not.toHaveBeenCalled();
  });

  it("caps the rotated token TTL at the family's remaining lifetime", async () => {
    const ageSeconds = 25 * 24 * 60 * 60; // 25 days in, 5 days left
    const familyCreatedAt = Date.now() - ageSeconds * 1000;

    await rotateRefreshToken("u1", "fam-1", "old-hash", payload, familyCreatedAt);

    const ttl = Number(redisMock.eval.mock.calls[0]?.[5]);
    expect(ttl).toBeLessThanOrEqual(
      ABSOLUTE_SESSION_TTL_SECONDS - ageSeconds + 2,
    );
    expect(ttl).toBeLessThan(25 * 24 * 60 * 60);
  });

  it("binds rotated refresh tokens to the surface through aud", async () => {
    redisMock.eval.mockResolvedValue(1);

    const rotated = await rotateRefreshToken(
      "u1",
      "fam-1",
      "old-hash",
      payload,
      Date.now(),
    );

    expect(rotated).not.toBeNull();
    const decoded = jwt.verify(rotated!.token, "refresh-secret", {
      audience: "customer-web",
    }) as { aud?: string; surface?: string };

    expect(decoded.aud).toBe("customer-web");
    expect(decoded.surface).toBe("customer-web");
    expect(() =>
      jwt.verify(rotated!.token, "refresh-secret", {
        audience: "nexus-clients",
      }),
    ).toThrow();
  });

  it("does not revoke a family when the token surface differs from logout", async () => {
    redisMock.del.mockClear();
    const token = jwt.sign(
      {
        id: "u1",
        familyId: "fam-1",
        surface: "seller-web",
        tokenType: "refresh",
      },
      "refresh-secret",
      { expiresIn: "7d" },
    );

    await revokeRefreshToken(token, "admin-web");
    expect(redisMock.del).not.toHaveBeenCalled();

    await revokeRefreshToken(token, "seller-web");
    expect(redisMock.del).toHaveBeenCalledTimes(1);
    expect(redisMock.del).toHaveBeenCalledWith(expect.stringContaining("fam-1"));
  });
});
