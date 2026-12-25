import { describe, it, expect, vi, beforeEach } from "vitest";

const { refreshRepo, userRepo, verifyTokenMock } = vi.hoisted(() => ({
  refreshRepo: {
    findRefreshTokenState: vi.fn(),
    hashRefreshToken: vi.fn(),
    issueRefreshToken: vi.fn(),
    revokeRefreshToken: vi.fn(),
    revokeTokenFamily: vi.fn(),
    rotateRefreshToken: vi.fn(),
    revokeAllRefreshTokens: vi.fn(),
  },
  userRepo: {
    findUserByIdIncludingDeleted: vi.fn(),
    findUserByEmail: vi.fn(),
    findUserById: vi.fn(),
    existsByEmailIncludingDeleted: vi.fn(),
  },
  verifyTokenMock: vi.fn(),
}));

vi.mock("../src/config/index.js", () => ({
  default: {
    jwt: {
      access_token_secret: "access-secret",
      access_token_expires_in: "15m",
      refresh_token_secret: "refresh-secret",
      refresh_token_expires_in: "7d",
      issuer: "nexus-identity",
      audience: "nexus-clients",
      password_reset_token_secret: "reset-secret",
      password_reset_token_expires_in: "15m",
    },
    bcrypt_salt_round: 4,
    internal_service_secret: "internal-secret",
    customer_client_url: "http://localhost:3000",
    seller_client_url: "http://localhost:5173",
    admin_client_url: "http://localhost:5174",
    allowed_origins: [],
    outbox: { sweep_interval_ms: 1200000 },
    serviceName: "identity-service",
    node_env: "test",
  },
}));

vi.mock("@nexus/service-kit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexus/service-kit")>();
  return { ...actual, verifyToken: verifyTokenMock };
});
vi.mock("../src/repositories/refreshToken.js", () => refreshRepo);
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
    user: { update: vi.fn(), findUnique: vi.fn() },
  },
}));
vi.mock("../src/lib/redis.js", () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    setex: vi.fn(),
    del: vi.fn(),
    getdel: vi.fn(),
  },
}));
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: vi.fn() }));
vi.mock("../src/events/outboxPoller.js", () => ({ triggerOutbox: vi.fn() }));
vi.mock("../src/repositories/auditLog.js", () => ({ writeAuditLog: vi.fn() }));
vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../src/utils/passwordHandler.js", () => ({
  hashPassword: vi.fn(),
  isPasswordMatched: vi.fn(),
}));
vi.mock("../src/utils/otp/generateOtp.js", () => ({ default: vi.fn() }));
vi.mock("../src/utils/otp/verifyOtp.js", () => ({ default: vi.fn() }));
vi.mock("../src/utils/otp/checkOtpRestrictions.js", () => ({
  default: vi.fn(),
}));
vi.mock("../src/utils/otp/trackOtpRequests.js", () => ({ default: vi.fn() }));
vi.mock("../src/modules/users/provisionAccount.js", () => ({
  provisionAccount: vi.fn(),
}));
vi.mock("../src/modules/users/user.service.js", () => ({
  UserService: { restoreUser: vi.fn() },
}));
vi.mock("../src/modules/seller/seller.service.js", () => ({
  SellerService: {},
}));
vi.mock("../src/modules/admin/admin.service.js", () => ({
  AdminService: {},
}));
vi.mock("../src/utils/handleLogin.js", () => ({
  checkLockout: vi.fn(),
  handleFailedLogin: vi.fn(),
  resetLoginAttempts: vi.fn(),
}));

import { AuthService } from "../src/modules/auth/auth.service.js";

const activeUser = (role: string[]) => ({
  id: "u1",
  email: "user@example.com",
  role,
  deletedAt: null,
});

const decoded = (role: string[], activeRole: string, surface = "customer-web") => ({
  id: "u1",
  email: "old@example.com",
  role,
  activeRole,
  familyId: "fam-1",
  tokenType: "refresh",
  surface,
});

describe("refresh token", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyTokenMock.mockReturnValue(decoded(["CUSTOMER"], "CUSTOMER"));
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
      activeUser(["CUSTOMER"]),
    );
    refreshRepo.hashRefreshToken.mockReturnValue("presented-hash");
    refreshRepo.findRefreshTokenState.mockResolvedValue({
      tokenHash: "presented-hash",
      familyCreatedAt: Date.now(),
      surface: "customer-web",
    });
    refreshRepo.rotateRefreshToken.mockResolvedValue({
      token: "new-refresh-token",
      familyId: "fam-1",
    });
  });

  it("rotates a valid token and issues a new access token", async () => {
    const result = await AuthService.refreshToken("good-token", "customer-web");

    expect(result.refreshToken).toBe("new-refresh-token");
    expect(result.accessToken).toBeTruthy();
    expect(refreshRepo.rotateRefreshToken).toHaveBeenCalledWith(
      "u1",
      "fam-1",
      "presented-hash",
      expect.objectContaining({
        id: "u1",
        activeRole: "CUSTOMER",
        surface: "customer-web",
      }),
      expect.any(Number),
    );
  });

  it("rebuilds the token from current roles, not the stale snapshot", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
      activeUser(["CUSTOMER", "SELLER"]),
    );

    await AuthService.refreshToken("good-token", "customer-web");

    expect(refreshRepo.rotateRefreshToken).toHaveBeenCalledWith(
      "u1",
      "fam-1",
      "presented-hash",
      expect.objectContaining({
        email: "user@example.com",
        role: ["CUSTOMER", "SELLER"],
        surface: "customer-web",
      }),
      expect.any(Number),
    );
  });

  it("revokes the whole family when a rotated token is reused", async () => {
    refreshRepo.findRefreshTokenState.mockResolvedValue({
      tokenHash: "stored-hash",
      familyCreatedAt: Date.now(),
      surface: "customer-web",
    });

    await expect(
      AuthService.refreshToken("old-token", "customer-web"),
    ).rejects.toThrow(
      /revoked/,
    );

    expect(refreshRepo.revokeTokenFamily).toHaveBeenCalledWith("u1", "fam-1");
    expect(refreshRepo.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it("returns a retryable 409 for the previous token inside the grace window", async () => {
    refreshRepo.findRefreshTokenState.mockResolvedValue({
      tokenHash: "current-hash",
      familyCreatedAt: Date.now(),
      surface: "customer-web",
      previousTokenHash: "presented-hash",
      previousRotatedAt: Date.now() - 1000,
    });

    await expect(
      AuthService.refreshToken("old-token", "customer-web"),
    ).rejects.toMatchObject({
      statusCode: 409,
    });

    expect(refreshRepo.revokeTokenFamily).not.toHaveBeenCalled();
    expect(refreshRepo.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it("revokes the family when the previous token is reused after the grace window", async () => {
    refreshRepo.findRefreshTokenState.mockResolvedValue({
      tokenHash: "current-hash",
      familyCreatedAt: Date.now(),
      surface: "customer-web",
      previousTokenHash: "presented-hash",
      previousRotatedAt: Date.now() - 11_000,
    });

    await expect(
      AuthService.refreshToken("old-token", "customer-web"),
    ).rejects.toThrow(
      /revoked/,
    );

    expect(refreshRepo.revokeTokenFamily).toHaveBeenCalledWith("u1", "fam-1");
    expect(refreshRepo.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it("returns 409 when a concurrent refresh already rotated the family", async () => {
    refreshRepo.findRefreshTokenState
      .mockResolvedValueOnce({
        tokenHash: "presented-hash",
        familyCreatedAt: Date.now(),
        surface: "customer-web",
      })
      .mockResolvedValueOnce({
        tokenHash: "new-hash",
        familyCreatedAt: Date.now(),
        surface: "customer-web",
        previousTokenHash: "presented-hash",
        previousRotatedAt: Date.now(),
      });
    refreshRepo.rotateRefreshToken.mockResolvedValue(null);

    await expect(
      AuthService.refreshToken("good-token", "customer-web"),
    ).rejects.toMatchObject({
      statusCode: 409,
    });

    expect(refreshRepo.revokeTokenFamily).not.toHaveBeenCalled();
  });

  it("rejects and revokes all families for a deleted account", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER"],
      deletedAt: "2026-01-01T00:00:00.000Z",
    });

    await expect(
      AuthService.refreshToken("good-token", "customer-web"),
    ).rejects.toThrow();

    expect(refreshRepo.revokeAllRefreshTokens).toHaveBeenCalledWith("u1");
    expect(refreshRepo.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it("revokes the presented refresh family on logout for its surface", async () => {
    await AuthService.logout("refresh-token", "seller-web");

    expect(refreshRepo.revokeRefreshToken).toHaveBeenCalledWith(
      "refresh-token",
      "seller-web",
    );
  });

  it("rejects and revokes the family when the active role was removed", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
      activeUser(["SELLER"]),
    );

    await expect(
      AuthService.refreshToken("good-token", "customer-web"),
    ).rejects.toThrow();

    expect(refreshRepo.revokeTokenFamily).toHaveBeenCalledWith("u1", "fam-1");
    expect(refreshRepo.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it("verifies refresh tokens against the route surface audience", async () => {
    await AuthService.refreshToken("good-token", "customer-web");

    expect(verifyTokenMock).toHaveBeenCalledWith(
      "good-token",
      "refresh-secret",
      "refresh",
      expect.objectContaining({ audience: "customer-web" }),
    );
  });

  it("rejects a refresh token minted for another surface without spending it", async () => {
    verifyTokenMock.mockReturnValue(
      decoded(["CUSTOMER", "SELLER"], "SELLER", "seller-web"),
    );

    await expect(
      AuthService.refreshToken("seller-token", "admin-web"),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(userRepo.findUserByIdIncludingDeleted).not.toHaveBeenCalled();
    expect(refreshRepo.findRefreshTokenState).not.toHaveBeenCalled();
    expect(refreshRepo.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it("rejects when the stored family surface does not match the route", async () => {
    verifyTokenMock.mockReturnValue(
      decoded(["CUSTOMER", "SELLER"], "SELLER", "seller-web"),
    );
    refreshRepo.findRefreshTokenState.mockResolvedValue({
      tokenHash: "presented-hash",
      familyCreatedAt: Date.now(),
      surface: "admin-web",
    });

    await expect(
      AuthService.refreshToken("seller-token", "seller-web"),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(refreshRepo.rotateRefreshToken).not.toHaveBeenCalled();
  });
});
