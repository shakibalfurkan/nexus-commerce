import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, redisMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { update: vi.fn() },
  },
  redisMock: {
    incr: vi.fn(),
    expire: vi.fn(),
    del: vi.fn(),
    multi: vi.fn(),
  },
}));

vi.mock("../src/lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../src/lib/redis.js", () => ({ redis: redisMock }));

import { handleFailedLogin, resetLoginAttempts } from "../src/utils/handleLogin.js";
import { identityKeys } from "../src/utils/identityKeys.js";

const lockChain = () => {
  const chain = {
    set: vi.fn(() => chain),
    del: vi.fn(() => chain),
    exec: vi.fn(async () => []),
  };
  return chain;
};

describe("login lockout (Redis-backed)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("starts the failure window on the first failed attempt", async () => {
    redisMock.incr.mockResolvedValue(1);

    await handleFailedLogin("u1");

    expect(redisMock.incr).toHaveBeenCalledWith(identityKeys.loginFailures("u1"));
    expect(redisMock.expire).toHaveBeenCalledWith(
      identityKeys.loginFailures("u1"),
      15 * 60,
    );
    expect(redisMock.multi).not.toHaveBeenCalled();
  });

  it("locks the account after 5 failed attempts and clears the counter", async () => {
    redisMock.incr.mockResolvedValue(5);
    const chain = lockChain();
    redisMock.multi.mockReturnValue(chain);

    await handleFailedLogin("u1");

    expect(redisMock.multi).toHaveBeenCalledTimes(1);
    expect(chain.set).toHaveBeenCalledWith(
      identityKeys.loginLock("u1"),
      "locked",
      "EX",
      15 * 60,
    );
    expect(chain.del).toHaveBeenCalledWith(identityKeys.loginFailures("u1"));
    expect(chain.exec).toHaveBeenCalledTimes(1);
  });

  it("does not touch Postgres when recording a failed login", async () => {
    redisMock.incr.mockResolvedValue(2);

    await handleFailedLogin("u1");

    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("clears failures and records last login on success", async () => {
    await resetLoginAttempts("u1");

    expect(redisMock.del).toHaveBeenCalledWith(identityKeys.loginFailures("u1"));
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { lastLoginAt: expect.any(Date) },
    });
  });
});
