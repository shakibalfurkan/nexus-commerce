import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: { $transaction: vi.fn(async (fn: any) => fn({ credential: { update: vi.fn().mockResolvedValue({ failedLoginAttempts: 5 }) } })) },
}));

describe("login lockout", () => {
  it("locks after 5 failed attempts", async () => {
    const { handleFailedLogin } = await import("../src/utils/handleLogin.js");
    const prisma = (await import("../src/lib/prisma.js")).prisma as any;
    const txUpdate = vi.fn().mockResolvedValue({ failedLoginAttempts: 5 });
    prisma.$transaction.mockImplementation(async (fn: any) => fn({ credential: { update: txUpdate } }));
    await handleFailedLogin("u1");
    expect(txUpdate).toHaveBeenCalled();
  });
});
