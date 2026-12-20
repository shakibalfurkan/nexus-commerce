import { describe, it, expect, vi, beforeEach } from "vitest";

const { refreshRepo, userRepo } = vi.hoisted(() => ({
  refreshRepo: { revokeAllRefreshTokens: vi.fn() },
  userRepo: {
    findUserById: vi.fn(),
    findUserByIdIncludingDeleted: vi.fn(),
    softDeleteUser: vi.fn(),
    anonymizeUser: vi.fn(),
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
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER"],
      deletedAt: new Date(),
    });
  });

  it("revokes all refresh families on soft delete", async () => {
    await UserService.deleteUser("u1", "u1");

    expect(userRepo.softDeleteUser).toHaveBeenCalled();
    expect(refreshRepo.revokeAllRefreshTokens).toHaveBeenCalledWith("u1");
  });

  it("revokes all refresh families on hard delete", async () => {
    await UserService.hardDeleteUser("u1", "admin");

    expect(userRepo.anonymizeUser).toHaveBeenCalled();
    expect(refreshRepo.revokeAllRefreshTokens).toHaveBeenCalledWith("u1");
  });

  it("does not revoke sessions when the account was never soft-deleted", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER"],
      deletedAt: null,
    });

    await expect(UserService.hardDeleteUser("u1", "admin")).rejects.toThrow(
      "Account must be deleted before permanent removal",
    );
    expect(userRepo.anonymizeUser).not.toHaveBeenCalled();
    expect(refreshRepo.revokeAllRefreshTokens).not.toHaveBeenCalled();
  });
});
