import { beforeEach, describe, expect, it, vi } from "vitest";

const { redisMock, userRepo, refreshRepo, issueTokenMock, provisionAccountMock } =
  vi.hoisted(() => ({
    redisMock: {
      get: vi.fn(),
      set: vi.fn(),
      setex: vi.fn(),
      del: vi.fn(),
      getdel: vi.fn(),
      eval: vi.fn(),
      scan: vi.fn(),
      multi: vi.fn(),
    },
    userRepo: {
      findUserById: vi.fn(),
      findUserByIdIncludingDeleted: vi.fn(),
      findUserByEmail: vi.fn(),
      findUserByEmailIncludingDeleted: vi.fn(),
      existsByEmailIncludingDeleted: vi.fn(),
      updateEmailVerifiedAt: vi.fn(),
      updatePasswordAndVerifyEmail: vi.fn(),
    },
    refreshRepo: {
      findRefreshTokenState: vi.fn(),
      hashRefreshToken: vi.fn(),
      issueRefreshToken: vi.fn(),
      revokeRefreshToken: vi.fn(),
      revokeTokenFamily: vi.fn(),
      rotateRefreshToken: vi.fn(),
      revokeAllRefreshTokens: vi.fn(),
    },
    issueTokenMock: vi.fn(() => "access-token"),
    provisionAccountMock: vi.fn(),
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
vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
    user: { findUnique: vi.fn() },
  },
}));
vi.mock("../src/lib/redis.js", () => ({ redis: redisMock }));
vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../src/utils/passwordHandler.js", () => ({
  hashPassword: vi.fn(async () => "hashed-password"),
  isPasswordMatched: vi.fn(),
}));
vi.mock("../src/utils/otp/generateOtp.js", () => ({
  default: vi.fn(() => "654321"),
}));
vi.mock("../src/utils/otp/verifyOtp.js", () => ({ default: vi.fn() }));
vi.mock("../src/utils/otp/checkOtpRestrictions.js", () => ({
  default: vi.fn(async () => true),
}));
vi.mock("../src/utils/otp/trackOtpRequests.js", () => ({
  default: vi.fn(async () => true),
}));
vi.mock("../src/utils/token/issueToken.js", () => ({
  issueAccessToken: issueTokenMock,
}));
vi.mock("@nexus/service-kit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexus/service-kit")>();
  return { ...actual, verifyToken: vi.fn() };
});
vi.mock("../src/repositories/refreshToken.js", () => refreshRepo);
vi.mock("../src/repositories/auditLog.js", () => ({ writeAuditLog: vi.fn() }));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/modules/users/provisionAccount.js", () => ({
  provisionAccount: provisionAccountMock,
}));
vi.mock("../src/modules/users/user.service.js", () => ({
  UserService: { restoreUser: vi.fn() },
}));
vi.mock("../src/utils/handleLogin.js", () => ({
  checkLockout: vi.fn(),
  handleFailedLogin: vi.fn(),
  resetLoginAttempts: vi.fn(),
}));
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: vi.fn() }));
vi.mock("../src/events/outboxPoller.js", () => ({ triggerOutbox: vi.fn() }));

import { AuthService } from "../src/modules/auth/auth.service.js";
import { emitDomainEvent } from "@nexus/kafka";
import { UserRoles } from "../src/generated/prisma/enums.js";
import { OtpPurpose, OTP_TTL_SECONDS } from "../src/constant/otp.js";
import { hmacSha256Hex } from "@nexus/service-kit";
import { otpKeys } from "../src/utils/otp/otpKeys.js";
import { AuthDomainEventTypes } from "@nexus/event-contracts";

const validRegistration = {
  role: [UserRoles.CUSTOMER],
  activeRole: UserRoles.CUSTOMER,
  surface: "customer-web" as const,
  email: "  User@Example.COM ",
  password: "Passw0rd!",
  name: "  Ada Lovelace  ",
  acceptTerms: true,
  marketingOptIn: true,
};

describe("self-service registration", () => {
  const fakeTx = { marker: "tx" };

  beforeEach(() => {
    vi.clearAllMocks();
    userRepo.existsByEmailIncludingDeleted.mockResolvedValue(false);
    userRepo.findUserById.mockImplementation(async (id: string) => ({
      id,
      email: "user@example.com",
      role: [UserRoles.CUSTOMER],
    }));
    refreshRepo.issueRefreshToken.mockResolvedValue({
      token: "refresh-token",
      familyId: "family-1",
    });
    provisionAccountMock.mockImplementation(async (input: { onProvisioned?: (tx: unknown) => Promise<void> }) => {
      await input.onProvisioned?.(fakeTx);
      return { id: "ignored" };
    });
  });

  it("creates an unverified account with terms/marketing consent and returns an immediate session", async () => {
    const result = await AuthService.registerSelfService(validRegistration);

    const input = provisionAccountMock.mock.calls[0]![0];
    expect(input).toMatchObject({
      email: "user@example.com",
      name: "Ada Lovelace",
      password: "hashed-password",
      role: [UserRoles.CUSTOMER],
      actorId: "system",
      emailVerifiedAt: null,
      marketingConsentAt: expect.any(Date),
      termsAcceptedAt: expect.any(Date),
    });
    expect(input.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );

    expect(result).toEqual({
      id: input.id,
      email: "user@example.com",
      role: [UserRoles.CUSTOMER],
      accessToken: "access-token",
      refreshToken: "refresh-token",
    });
    expect(refreshRepo.issueRefreshToken).toHaveBeenCalledWith(
      expect.objectContaining({
        id: input.id,
        email: "user@example.com",
        role: [UserRoles.CUSTOMER],
        activeRole: UserRoles.CUSTOMER,
        surface: "customer-web",
      }),
      input.id,
    );
  });

  it("stores the HMAC of the verification OTP and emits the OTP event inside provisioning", async () => {
    await AuthService.registerSelfService(validRegistration);

    const expectedHash = hmacSha256Hex("654321", "internal-secret");
    expect(redisMock.setex).toHaveBeenCalledWith(
      otpKeys.otp("user@example.com", OtpPurpose.EMAIL_VERIFICATION),
      OTP_TTL_SECONDS,
      expectedHash,
    );

    expect(emitDomainEvent).toHaveBeenCalledWith(fakeTx, {
      eventType: AuthDomainEventTypes.EMAIL_VERIFICATION_OTP_SENT,
      aggregateId: expect.any(String),
      payload: {
        name: "Ada Lovelace",
        email: "user@example.com",
        otp: "654321",
      },
    });
  });

  it("records no marketing consent when opt-in is omitted", async () => {
    await AuthService.registerSelfService({
      ...validRegistration,
      marketingOptIn: undefined,
    });

    expect(provisionAccountMock.mock.calls[0]![0]).toMatchObject({
      marketingConsentAt: null,
    });
  });

  it("rejects false terms before creating an account or OTP", async () => {
    await expect(
      AuthService.registerSelfService({
        ...validRegistration,
        acceptTerms: false,
      }),
    ).rejects.toThrow(/Terms and Conditions/);

    expect(provisionAccountMock).not.toHaveBeenCalled();
    expect(redisMock.setex).not.toHaveBeenCalled();
  });

  it("rejects an existing email (including soft-deleted accounts)", async () => {
    userRepo.existsByEmailIncludingDeleted.mockResolvedValue(true);

    await expect(
      AuthService.registerSelfService(validRegistration),
    ).rejects.toThrow(/already exists/);

    expect(provisionAccountMock).not.toHaveBeenCalled();
    expect(redisMock.setex).not.toHaveBeenCalled();
  });

  it("removes the OTP if provisioning rolls back", async () => {
    provisionAccountMock.mockRejectedValue(new Error("db down"));

    await expect(
      AuthService.registerSelfService(validRegistration),
    ).rejects.toThrow("db down");

    expect(redisMock.del).toHaveBeenCalledWith(
      otpKeys.otp("user@example.com", OtpPurpose.EMAIL_VERIFICATION),
    );
  });
});
