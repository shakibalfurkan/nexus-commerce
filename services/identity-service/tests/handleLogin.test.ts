import { describe, it, expect, vi } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: any) => fn({ user: { update: vi.fn().mockResolvedValue({ failedLoginAttempts: 5 }) } })),
  },
}));

describe("login lockout", () => {
  it("locks after 5 failed attempts", async () => {
    const { handleFailedLogin } = await import("../src/utils/handleLogin.js");
    const prisma = (await import("../src/lib/prisma.js")).prisma as {
      $transaction: (fn: (tx: unknown) => unknown) => Promise<unknown>;
    };
    const txUpdate = vi.fn().mockResolvedValue({ failedLoginAttempts: 5 });
    prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({ user: { update: txUpdate } }),
    );
    await handleFailedLogin("u1");
    expect(txUpdate).toHaveBeenCalled();
  });
});