import { describe, it, expect, vi, beforeEach } from "vitest";

const { refreshRepo, userRepo } = vi.hoisted(() => ({
  refreshRepo: { revokeAllRefreshTokens: vi.fn() },
  userRepo: {
    findUserById: vi.fn(),
    softDeleteUser: vi.fn(),
    hardDeleteUser: vi.fn(),
    restoreUser: vi.fn(),
  },
}));

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
  },
}));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/repositories/auditLog.js", () => ({ writeAuditLog: vi.fn() }));
vi.mock("../src/repositories/refreshToken.js", () => refreshRepo);
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: vi.fn() }));
vi.mock("../src/events/outboxPoller.js", () => ({ triggerOutbox: vi.fn() }));

import { UserService } from "../src/modules/users/user.service.js";

describe("account deletion revokes sessions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userRepo.findUserById.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER"],
    });
  });

  it("revokes all refresh families on soft delete", async () => {
    await UserService.deleteUser("u1", "u1");

    expect(userRepo.softDeleteUser).toHaveBeenCalled();
    expect(refreshRepo.revokeAllRefreshTokens).toHaveBeenCalledWith("u1");
  });

  it("revokes all refresh families on hard delete", async () => {
    await UserService.hardDeleteUser("u1", "admin");

    expect(userRepo.hardDeleteUser).toHaveBeenCalled();
    expect(refreshRepo.revokeAllRefreshTokens).toHaveBeenCalledWith("u1");
  });
});
