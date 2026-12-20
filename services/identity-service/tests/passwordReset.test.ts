import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

vi.mock("crypto", async () => {
  const actual = await vi.importActual<typeof import("crypto")>("crypto");
  let counter = 0;
  return {
    ...actual,
    default: {
      ...actual,
      randomBytes: () => Buffer.from((counter++).toString(16).padStart(64, "0"), "hex"),
    },
  };
});

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
  },
}));

vi.mock("../src/repositories/user.js", () => ({
  findUserByEmail: vi.fn().mockResolvedValue({ id: "u1", email: "u@example.com" }),
  findUserByIdIncludingDeleted: vi.fn().mockResolvedValue({
    id: "u1",
    email: "u@example.com",
    deletedAt: null,
  }),
  findUserByEmailIncludingDeleted: vi.fn(),
  updatePasswordAndVerifyEmail: vi.fn(),
}));

vi.mock("../src/repositories/auditLog.js", () => ({
  writeAuditLog: vi.fn(),
}));

vi.mock("../src/repositories/refreshToken.js", () => ({
  revokeAllRefreshTokens: vi.fn(),
}));

vi.mock("../src/lib/redis.js", () => ({
  redis: {
    set: vi.fn(),
    get: vi.fn(),
    getdel: vi.fn(),
    del: vi.fn(),
  },
}));

vi.mock("../src/modules/users/user.service.js", () => ({
  UserService: { restoreUser: vi.fn() },
}));
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: vi.fn() }));
vi.mock("../src/events/outboxPoller.js", () => ({ triggerOutbox: vi.fn() }));
vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe("password reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects a missing or unrecognized X-Client-Type before account lookup", async () => {
    const { AuthService } = await import("../src/modules/auth/auth.service.js");
    const userRepo = (await import("../src/repositories/user.js")).findUserByEmail as (
      email: string,
    ) => Promise<unknown>;

    for (const clientType of [undefined, "bogus-web"]) {
      await expect(
        AuthService.requestPasswordReset("u@example.com", clientType),
      ).rejects.toMatchObject({
        statusCode: 400,
        field: "CLIENT_TYPE_MISMATCH",
      });
    }
    expect(userRepo).not.toHaveBeenCalled();
  });

  it("rejects a missing/expired token", async () => {
    const { AuthService } = await import("../src/modules/auth/auth.service.js");
    const redis = (await import("../src/lib/redis.js")).redis as {
      getdel: (key: string) => Promise<string | null>;
      get: (key: string) => Promise<string | null>;
    };
    redis.getdel.mockResolvedValueOnce(null);
    await expect(
      AuthService.verifyPasswordReset({ resetToken: "0".repeat(64), newPassword: "Passw0rd!" }),
    ).rejects.toThrow();
  });

  it("consumes a token only once", async () => {
    const { AuthService } = await import("../src/modules/auth/auth.service.js");
    const redis = (await import("../src/lib/redis.js")).redis as {
      getdel: (key: string) => Promise<string | null>;
      get: (key: string) => Promise<string | null>;
      del: (key: string) => Promise<number>;
    };
    const prisma = (await import("../src/lib/prisma.js")).prisma as {
      $transaction: (fn: (tx: unknown) => unknown) => Promise<unknown>;
    };
    const revoke = (await import("../src/repositories/refreshToken.js")).revokeAllRefreshTokens as (
      id: string,
    ) => Promise<void>;
    const updatePassword = (await import("../src/repositories/user.js"))
      .updatePasswordAndVerifyEmail as (id: string, hash: string, tx: unknown) => Promise<void>;

    const token = "0".repeat(64);
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const tx = {};

    prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(tx));

    redis.getdel.mockResolvedValueOnce("u1");
    redis.get.mockResolvedValueOnce(tokenHash);
    await AuthService.verifyPasswordReset({ resetToken: token, newPassword: "Passw0rd!" });

    expect(updatePassword).toHaveBeenCalledWith(
      "u1",
      expect.any(String),
      expect.anything(),
    );

    redis.getdel.mockResolvedValueOnce(null);
    await expect(
      AuthService.verifyPasswordReset({ resetToken: token, newPassword: "Passw0rd!" }),
    ).rejects.toThrow();

    expect(revoke).toHaveBeenCalledWith("u1");
    expect(redis.del).toHaveBeenCalled();
  });

  it("invalidates an older token when a new reset is requested", async () => {
    const { AuthService } = await import("../src/modules/auth/auth.service.js");
    const redis = (await import("../src/lib/redis.js")).redis as {
      set: (key: string, value: string, ...args: unknown[]) => Promise<string>;
    };
    const recorded: Array<[string, string]> = [];
    redis.set.mockImplementation(async (key: string, value: string) => {
      recorded.push([key, value]);
      return "OK";
    });

    await AuthService.requestPasswordReset("u@example.com", "customer-web");
    await AuthService.requestPasswordReset("u@example.com", "customer-web");

    const userKeyCalls = recorded.filter(([key]) => key === "identity:pwreset:user:u1");
    expect(userKeyCalls).toHaveLength(2);
    expect(userKeyCalls[0][1]).not.toBe(userKeyCalls[1][1]);
  });

  it("revokes all refresh token families on reset", async () => {
    const { AuthService } = await import("../src/modules/auth/auth.service.js");
    const redis = (await import("../src/lib/redis.js")).redis as {
      getdel: (key: string) => Promise<string | null>;
      get: (key: string) => Promise<string | null>;
      del: (key: string) => Promise<number>;
    };
    const revoke = (await import("../src/repositories/refreshToken.js")).revokeAllRefreshTokens as (
      id: string,
    ) => Promise<void>;

    const token = "0".repeat(64);
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    redis.getdel.mockResolvedValueOnce("u1");
    redis.get.mockResolvedValueOnce(tokenHash);
    await AuthService.verifyPasswordReset({ resetToken: token, newPassword: "Passw0rd!" });

    expect(revoke).toHaveBeenCalledWith("u1");
  });
});
