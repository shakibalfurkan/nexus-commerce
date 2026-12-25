import { describe, it, expect, vi, beforeEach } from "vitest";

const { store, redisMock, userRepo, provisionAccountMock } = vi.hoisted(() => {
  const store = new Map<string, string>();
  const redisMock = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return "OK";
    }),
    setex: vi.fn(async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
      return "OK";
    }),
    del: vi.fn(async (...keys: string[]) => {
      keys.forEach((key) => store.delete(key));
      return keys.length;
    }),
    multi: vi.fn(() => {
      const ops: Array<["set" | "del", ...unknown[]]> = [];
      const chain = {
        set: (key: string, value: string, ...rest: unknown[]) => {
          ops.push(["set", key, value, ...rest]);
          return chain;
        },
        del: (...keys: string[]) => {
          ops.push(["del", ...keys]);
          return chain;
        },
        exec: async () => {
          for (const op of ops) {
            if (op[0] === "set") {
              store.set(op[1] as string, op[2] as string);
            } else {
              for (const key of op.slice(1)) store.delete(key as string);
            }
          }
          return [];
        },
      };
      return chain;
    }),
  };
  const userRepo = {
    findUserByEmail: vi.fn().mockResolvedValue(null),
    findUserById: vi.fn(),
    findUserByIdIncludingDeleted: vi.fn(),
    existsByEmailIncludingDeleted: vi.fn().mockResolvedValue(false),
  };
  const provisionAccountMock = vi.fn();
  return { store, redisMock, userRepo, provisionAccountMock };
});

vi.mock("../src/config/index.js", () => ({
  default: {
    internal_service_secret: "internal-secret",
    bcrypt_salt_round: 4,
    jwt: {
      access_token_secret: "access-secret",
      access_token_expires_in: "15m",
      refresh_token_secret: "refresh-secret",
      refresh_token_expires_in: "7d",
      password_reset_token_secret: "reset-secret",
      password_reset_token_expires_in: "15m",
    },
    customer_client_url: "http://localhost:3000",
    seller_client_url: "http://localhost:5173",
    admin_client_url: "http://localhost:5174",
    allowed_origins: [],
    outbox: { sweep_interval_ms: 1200000 },
    serviceName: "identity-service",
    node_env: "test",
  },
}));
vi.mock("../src/lib/redis.js", () => ({ redis: redisMock }));
vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
    user: { update: vi.fn() },
  },
}));
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: vi.fn() }));
vi.mock("../src/events/outboxPoller.js", () => ({ triggerOutbox: vi.fn() }));
vi.mock("../src/repositories/auditLog.js", () => ({ writeAuditLog: vi.fn() }));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/repositories/refreshToken.js", () => ({
  findActiveTokenHash: vi.fn(),
  hashRefreshToken: vi.fn(),
  issueRefreshToken: vi.fn().mockResolvedValue({ token: "refresh-token", familyId: "fam" }),
  revokeRefreshToken: vi.fn(),
  revokeTokenFamily: vi.fn(),
  rotateRefreshToken: vi.fn(),
  revokeAllRefreshTokens: vi.fn(),
}));
vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../src/utils/passwordHandler.js", () => ({
  hashPassword: vi.fn(async () => "hashed-password"),
  isPasswordMatched: vi.fn(),
}));
vi.mock("../src/utils/otp/generateOtp.js", () => ({
  default: vi.fn(() => "123456"),
}));
vi.mock("../src/utils/otp/checkOtpRestrictions.js", () => ({
  default: vi.fn(async () => true),
}));
vi.mock("../src/utils/otp/trackOtpRequests.js", () => ({
  default: vi.fn(async () => true),
}));
vi.mock("../src/modules/users/provisionAccount.js", () => ({
  provisionAccount: provisionAccountMock,
}));
vi.mock("../src/modules/users/user.service.js", () => ({
  UserService: { restoreUser: vi.fn() },
}));
vi.mock("../src/modules/seller/seller.service.js", () => ({ SellerService: {} }));
vi.mock("../src/modules/admin/admin.service.js", () => ({ AdminService: {} }));
vi.mock("../src/utils/handleLogin.js", () => ({
  checkLockout: vi.fn(),
  handleFailedLogin: vi.fn(),
  resetLoginAttempts: vi.fn(),
}));

import { UserRoles } from "../src/generated/prisma/enums.js";
import { AuthService } from "../src/modules/auth/auth.service.js";
import verifyOtp from "../src/utils/otp/verifyOtp.js";
import { hmacSha256Hex } from "@nexus/service-kit";
import { otpKeys } from "../src/utils/otp/otpKeys.js";
import { OtpPurpose } from "../src/constant/otp.js";

const email = "user@example.com";
const purpose = OtpPurpose.EMAIL_VERIFICATION;
const plaintextOtp = "123456";
const hashedOtp = hmacSha256Hex(plaintextOtp, "internal-secret");

const registration = {
  role: [UserRoles.CUSTOMER],
  activeRole: UserRoles.CUSTOMER,
  surface: "customer-web" as const,
  email,
  password: "Passw0rd!",
  name: "A User",
  acceptTerms: true,
  marketingOptIn: true,
};

const userRow = {
  id: "u1",
  email,
  name: "A User",
  role: [UserRoles.CUSTOMER],
  emailVerifiedAt: null,
  suspendedAt: null,
  deletedAt: null,
};

describe("registration OTP hashing", () => {
  beforeEach(() => {
    store.clear();
    vi.clearAllMocks();
    userRepo.findUserById.mockResolvedValue(userRow);
    provisionAccountMock.mockResolvedValue(userRow);
  });

  it("stores the HMAC of the OTP, never the plaintext", async () => {
    await AuthService.registerSelfService(registration);

    const stored = store.get(otpKeys.otp(email, purpose));
    expect(stored).toBe(hashedOtp);
    expect(stored).not.toBe(plaintextOtp);
  });

  it("verifies the plaintext OTP against the stored hash and consumes it", async () => {
    await AuthService.registerSelfService(registration);

    await expect(verifyOtp(email, plaintextOtp)).resolves.toBeUndefined();
    expect(store.has(otpKeys.otp(email, purpose))).toBe(false);
  });

  it("rejects a plaintext value stored at the OTP key", async () => {
    store.set(otpKeys.otp(email, purpose), plaintextOtp);

    await expect(verifyOtp(email, plaintextOtp)).rejects.toThrow(/Invalid OTP/);
  });

  it("hashes the OTP on resend too", async () => {
    await AuthService.registerSelfService(registration);
    store.delete(otpKeys.otp(email, purpose));

    await AuthService.resendEmailVerification("u1");

    expect(store.get(otpKeys.otp(email, purpose))).toBe(hashedOtp);
  });

  it("creates an unverified account and provisions the marketing consent timestamp", async () => {
    await AuthService.registerSelfService(registration);

    expect(provisionAccountMock).toHaveBeenCalledWith(
      expect.objectContaining({
        email,
        name: "A User",
        role: [UserRoles.CUSTOMER],
        emailVerifiedAt: null,
        marketingConsentAt: expect.any(Date),
        onProvisioned: expect.any(Function),
      }),
    );
  });

  it("rejects registration without accepting the terms", async () => {
    await expect(
      AuthService.registerSelfService({ ...registration, acceptTerms: false }),
    ).rejects.toThrow(/Terms and Conditions/);
    expect(provisionAccountMock).not.toHaveBeenCalled();
  });
});
