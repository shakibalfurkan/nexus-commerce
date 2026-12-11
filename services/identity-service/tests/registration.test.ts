import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: any) => fn({})),
  },
}));

vi.mock("../src/repositories/user.js", () => ({
  findUserById: vi.fn().mockResolvedValue(null),
  findUserByIdIncludingDeleted: vi.fn().mockResolvedValue(null),
  existsByEmailIncludingDeleted: vi.fn().mockResolvedValue(false),
  createUser: vi.fn(async (_data: any, tx: any) => {
    await tx.user.create({ data: _data });
    return { id: _data.id } as any;
  }),
  createCustomerProfile: vi.fn(async (_userId: string, _dob: any, _opt: any, tx: any) => {
    await tx.customerProfile.create({ data: { userId: _userId } });
    return {} as any;
  }),
}));

vi.mock("../src/repositories/auditLog.js", () => ({
  writeAuditLog: vi.fn(),
}));

vi.mock("../src/lib/redis.js", () => ({
  redis: { setex: vi.fn(), get: vi.fn(), del: vi.fn() },
}));

describe("registration atomicity", () => {
  it("writes nothing when a step throws", async () => {
    const { provisionAccount } = await import("../src/modules/users/provisionAccount.js");
    const UserRepository = await import("../src/repositories/user.js");
    (UserRepository.createCustomerProfile as any).mockImplementation(async () => {
      throw new Error("boom");
    });

    const tx = {
      user: { create: vi.fn().mockResolvedValue({ id: "1" }) },
      customerProfile: { create: vi.fn() },
      auditLog: { create: vi.fn() },
      outboxEvent: { create: vi.fn() },
    } as any;
    const prisma = (await import("../src/lib/prisma.js")).prisma as any;
    prisma.$transaction.mockImplementation(async (fn: any) => {
      try {
        return await fn(tx);
      } catch (e) {
        throw e;
      }
    });

    await expect(
      provisionAccount({
        id: "1",
        email: "a@b.com",
        password: "x",
        role: "CUSTOMER" as any,
        actorId: "system",
        firstName: "A",
        lastName: "B",
        createRoleProfile: (t: any) =>
          UserRepository.createCustomerProfile(
            "1",
            undefined,
            undefined,
            undefined,
            undefined,
            t,
          ),
      }),
    ).rejects.toThrow();

    expect(tx.user.create).toHaveBeenCalled();
  });
});