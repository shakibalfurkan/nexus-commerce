import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, passwordMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
  passwordMock: { isPasswordMatched: vi.fn(), hashPassword: vi.fn() },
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
vi.mock("../src/lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../src/lib/redis.js", () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    setex: vi.fn(),
    del: vi.fn(),
    getdel: vi.fn(),
  },
}));
vi.mock("../src/utils/passwordHandler.js", () => ({
  hashPassword: passwordMock.hashPassword,
  isPasswordMatched: passwordMock.isPasswordMatched,
}));
vi.mock("../src/repositories/refreshToken.js", () => ({
  findRefreshTokenState: vi.fn(),
  hashRefreshToken: vi.fn(),
  issueRefreshToken: vi.fn(),
  revokeRefreshToken: vi.fn(),
  revokeTokenFamily: vi.fn(),
  rotateRefreshToken: vi.fn(),
  revokeAllRefreshTokens: vi.fn(),
}));
vi.mock("../src/repositories/user.js", () => ({
  findUserByIdIncludingDeleted: vi.fn(),
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
  existsByEmailIncludingDeleted: vi.fn(),
  createCustomerProfile: vi.fn(),
}));
vi.mock("../src/repositories/auditLog.js", () => ({ writeAuditLog: vi.fn() }));
vi.mock("../src/events/outboxPoller.js", () => ({ triggerOutbox: vi.fn() }));
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: vi.fn() }));
vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../src/utils/otp/generateOtp.js", () => ({ default: vi.fn() }));
vi.mock("../src/utils/otp/verifyOtp.js", () => ({ default: vi.fn() }));
vi.mock("../src/utils/otp/checkOtpRestrictions.js", () => ({
  default: vi.fn(),
}));
vi.mock("../src/utils/otp/trackOtpRequests.js", () => ({
  default: vi.fn(),
}));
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

import { verifyCredentials } from "../src/modules/auth/auth.service.js";

describe("login lockout and account enumeration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    passwordMock.isPasswordMatched.mockResolvedValue(false);
  });

  it("rejects a locked account before running bcrypt", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      passwordHash: "hash",
      failedLoginAttempts: 5,
      lockedUntil: new Date(Date.now() + 60_000),
    });

    await expect(
      verifyCredentials("user@example.com", "password"),
    ).rejects.toThrow("Invalid email or password");

    expect(passwordMock.isPasswordMatched).not.toHaveBeenCalled();
  });

  it("uses the same error for an unknown email as for a locked account", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const unknownError = await verifyCredentials(
      "nobody@example.com",
      "password",
    ).catch((err: unknown) => err);

    prismaMock.user.findUnique.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      passwordHash: "hash",
      failedLoginAttempts: 5,
      lockedUntil: new Date(Date.now() + 60_000),
    });

    const lockedError = await verifyCredentials(
      "user@example.com",
      "password",
    ).catch((err: unknown) => err);

    expect((unknownError as Error).message).toBe(
      (lockedError as Error).message,
    );
    expect((unknownError as { statusCode: number }).statusCode).toBe(
      (lockedError as { statusCode: number }).statusCode,
    );
  });
});
