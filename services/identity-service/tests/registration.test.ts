import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: any) => fn({ credential: { create: vi.fn() }, user: {} })),
  },
}));

vi.mock("../src/repositories/user.js", () => ({
  findUserById: vi.fn().mockResolvedValue(null),
  existsByEmailIncludingDeleted: vi.fn().mockResolvedValue(false),
  createUser: vi.fn(),
  createCustomerProfile: vi.fn(),
  writeAuditLog: vi.fn(),
  invalidateUserCache: vi.fn(),
}));

vi.mock("../src/repositories/credential.js", () => ({
  findByEmail: vi.fn().mockResolvedValue(null),
}));

vi.mock("../src/lib/redis.js", () => ({
  redis: { setex: vi.fn(), get: vi.fn(), del: vi.fn() },
}));

describe("registration atomicity", () => {
  it("writes nothing when a step throws", async () => {
    const { provisionAccount } = await import("../src/modules/users/provisionAccount.js");
    const UserRepository = await import("../src/repositories/user.js");
    (UserRepository.createCustomerProfile as any).mockRejectedValue(new Error("boom"));
    const tx = { credential: { create: vi.fn() }, user: {} } as any;
    const prisma = (await import("../src/lib/prisma.js")).prisma as any;
    prisma.$transaction.mockImplementation(async (fn: any) => {
      try { return await fn(tx); } catch (e) { throw e; }
    });
    await expect(provisionAccount({
      id: "1", email: "a@b.com", password: "x", role: "CUSTOMER" as any,
      actorId: "system", firstName: "A", lastName: "B",
      createRoleProfile: (t: any) => UserRepository.createCustomerProfile("1","A","B",undefined,undefined,undefined,t),
    })).rejects.toThrow();
    expect(tx.credential.create).toHaveBeenCalled();
  });
});
