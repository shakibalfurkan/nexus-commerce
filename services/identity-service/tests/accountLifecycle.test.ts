import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  userRepo,
  auditMock,
  emitEventMock,
  triggerOutboxMock,
  refreshMock,
} = vi.hoisted(() => {
  const tx = { marker: "tx" };
  return {
    prismaMock: {
      tx,
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    },
    userRepo: {
      findUserByIdIncludingDeleted: vi.fn(),
      suspendUser: vi.fn(),
      reinstateUser: vi.fn(),
      restoreUser: vi.fn(),
      softDeleteUser: vi.fn(),
      anonymizeUser: vi.fn(),
      findUserById: vi.fn(),
    },
    auditMock: { writeAuditLog: vi.fn() },
    emitEventMock: vi.fn(),
    triggerOutboxMock: vi.fn(),
    refreshMock: { revokeAllRefreshTokens: vi.fn() },
  };
});

vi.mock("../src/lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/repositories/shippingAddress.js", () => ({
  findDefault: vi.fn(),
}));
vi.mock("../src/repositories/auditLog.js", () => auditMock);
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: emitEventMock }));
vi.mock("../src/events/outboxPoller.js", () => ({
  triggerOutbox: triggerOutboxMock,
}));
vi.mock("../src/repositories/refreshToken.js", () => refreshMock);

import { UserService } from "../src/modules/users/user.service.js";
import { UserRoles } from "../src/generated/prisma/enums.js";
import { UserDomainEventTypes } from "@nexus/event-contracts";

const activeUser = {
  id: "u1",
  email: "user@example.com",
  name: "Ada",
  role: [UserRoles.CUSTOMER],
  suspendedAt: null,
  suspensionReason: null,
  deletedAt: null,
  deletedBy: null,
};

describe("account moderation lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("suspendUser", () => {
    it("sets suspension state, audits and emits user.suspended in one transaction, then revokes sessions", async () => {
      const suspended = {
        ...activeUser,
        suspendedAt: "2026-12-19T00:00:00.000Z",
        suspensionReason: "Chargeback abuse",
      };
      userRepo.findUserByIdIncludingDeleted
        .mockResolvedValueOnce(activeUser)
        .mockResolvedValueOnce(suspended);

      const result = await UserService.suspendUser(
        "u1",
        "admin-1",
        UserRoles.ADMIN,
        "  Chargeback abuse  ",
      );

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(userRepo.suspendUser).toHaveBeenCalledWith(
        "u1",
        "Chargeback abuse",
        prismaMock.tx,
        expect.any(Date),
      );
      expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
        prismaMock.tx,
        expect.objectContaining({
          actorId: "admin-1",
          action: "USER_SUSPENDED",
          targetId: "u1",
          targetType: "User",
          newValues: expect.objectContaining({
            suspendedAt: expect.any(String),
            suspensionReason: "Chargeback abuse",
          }),
          metadata: { suspensionReason: "Chargeback abuse" },
        }),
      );
      expect(emitEventMock).toHaveBeenCalledWith(prismaMock.tx, {
        eventType: UserDomainEventTypes.USER_SUSPENDED,
        aggregateId: "u1",
        payload: {
          userId: "u1",
          email: "user@example.com",
          suspendedAt: expect.any(String),
          suspensionReason: "Chargeback abuse",
        },
      });
      expect(refreshMock.revokeAllRefreshTokens).toHaveBeenCalledWith("u1");
      expect(triggerOutboxMock).toHaveBeenCalledTimes(1);
      expect(result).toEqual(suspended);
    });

    it("is idempotent when the account is already suspended", async () => {
      const suspended = {
        ...activeUser,
        suspendedAt: "2026-12-19T00:00:00.000Z",
        suspensionReason: "existing",
      };
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(suspended);

      const result = await UserService.suspendUser(
        "u1",
        "admin-1",
        UserRoles.ADMIN,
        "new reason",
      );

      expect(result).toEqual(suspended);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(refreshMock.revokeAllRefreshTokens).not.toHaveBeenCalled();
      expect(triggerOutboxMock).not.toHaveBeenCalled();
    });

    it("rejects missing/deleted targets, empty reasons, self-action and non-super-admin admin targets", async () => {
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(null);
      await expect(
        UserService.suspendUser("u1", "admin-1", UserRoles.ADMIN, "x"),
      ).rejects.toThrow("User not found");

      userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
        ...activeUser,
        deletedAt: "2026-12-01T00:00:00.000Z",
      });
      await expect(
        UserService.suspendUser("u1", "admin-1", UserRoles.ADMIN, "x"),
      ).rejects.toThrow("User not found");

      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(activeUser);
      await expect(
        UserService.suspendUser("u1", "u1", UserRoles.ADMIN, "x"),
      ).rejects.toThrow(/your own account/);
      await expect(
        UserService.suspendUser("u1", "admin-1", UserRoles.ADMIN, "   "),
      ).rejects.toThrow(/reason is required/);

      userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
        ...activeUser,
        id: "target-admin",
        role: [UserRoles.ADMIN],
      });
      await expect(
        UserService.suspendUser("target-admin", "admin-1", UserRoles.ADMIN, "x"),
      ).rejects.toThrow(/SUPER_ADMIN/);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("allows a SUPER_ADMIN to suspend an admin account", async () => {
      const target = { ...activeUser, id: "target-admin", role: [UserRoles.ADMIN] };
      userRepo.findUserByIdIncludingDeleted
        .mockResolvedValueOnce(target)
        .mockResolvedValueOnce(target);

      await UserService.suspendUser(
        "target-admin",
        "super-1",
        UserRoles.SUPER_ADMIN,
        "investigation",
      );

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(refreshMock.revokeAllRefreshTokens).toHaveBeenCalledWith(
        "target-admin",
      );
    });
  });

  describe("reinstateUser", () => {
    it("clears suspension state, audits and emits user.reinstated atomically", async () => {
      const suspended = {
        ...activeUser,
        suspendedAt: "2026-12-19T00:00:00.000Z",
        suspensionReason: "mistake",
      };
      const reinstated = { ...activeUser };
      userRepo.findUserByIdIncludingDeleted.mockResolvedValueOnce(suspended);
      userRepo.reinstateUser.mockResolvedValueOnce(reinstated);

      const result = await UserService.reinstateUser(
        "u1",
        "admin-1",
        UserRoles.ADMIN,
      );

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(userRepo.reinstateUser).toHaveBeenCalledWith(
        "u1",
        prismaMock.tx,
      );
      expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
        prismaMock.tx,
        expect.objectContaining({
          actorId: "admin-1",
          action: "USER_REINSTATED",
          targetId: "u1",
          oldValues: {
            suspendedAt: "2026-12-19T00:00:00.000Z",
            suspensionReason: "mistake",
          },
          newValues: { suspendedAt: null, suspensionReason: null },
        }),
      );
      expect(emitEventMock).toHaveBeenCalledWith(prismaMock.tx, {
        eventType: UserDomainEventTypes.USER_REINSTATED,
        aggregateId: "u1",
        payload: { userId: "u1", email: "user@example.com" },
      });
      expect(refreshMock.revokeAllRefreshTokens).not.toHaveBeenCalled();
      expect(triggerOutboxMock).toHaveBeenCalledTimes(1);
      expect(result).toEqual(reinstated);
    });

    it("is idempotent when the account is not suspended", async () => {
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(activeUser);

      await expect(
        UserService.reinstateUser("u1", "admin-1", UserRoles.ADMIN),
      ).resolves.toEqual(activeUser);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(triggerOutboxMock).not.toHaveBeenCalled();
    });

    it("rejects self-reinstatement and non-super-admin reinstatement of admins", async () => {
      const suspended = {
        ...activeUser,
        suspendedAt: "2026-12-19T00:00:00.000Z",
        suspensionReason: "x",
      };
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(suspended);
      await expect(
        UserService.reinstateUser("u1", "u1", UserRoles.ADMIN),
      ).rejects.toThrow(/your own account/);

      userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
        ...suspended,
        id: "target-admin",
        role: [UserRoles.ADMIN],
      });
      await expect(
        UserService.reinstateUser("target-admin", "admin-1", UserRoles.ADMIN),
      ).rejects.toThrow(/SUPER_ADMIN/);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("restoreUser windows", () => {
    const daysAgo = (days: number) =>
      new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const deletedUser = (overrides: Record<string, unknown> = {}) => ({
      ...activeUser,
      deletedAt: daysAgo(1),
      deletedBy: "SELF",
      ...overrides,
    });

    beforeEach(() => {
      userRepo.restoreUser.mockImplementation(async (id: string) => ({
        ...activeUser,
        id,
      }));
    });

    it("restores within the admin 60-day window and emits user.restored atomically", async () => {
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
        deletedUser({ deletedAt: daysAgo(59), deletedBy: "ADMIN" }),
      );

      const result = await UserService.restoreUser("u1", "admin-1", true);

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(userRepo.restoreUser).toHaveBeenCalledWith("u1", prismaMock.tx);
      expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
        prismaMock.tx,
        expect.objectContaining({
          actorId: "admin-1",
          action: "USER_RESTORED",
          targetId: "u1",
          newValues: { email: "user@example.com", role: [UserRoles.CUSTOMER] },
        }),
      );
      expect(emitEventMock).toHaveBeenCalledWith(prismaMock.tx, {
        eventType: UserDomainEventTypes.USER_RESTORED,
        aggregateId: "u1",
        payload: { userId: "u1", email: "user@example.com" },
      });
      expect(triggerOutboxMock).toHaveBeenCalledTimes(1);
      expect(result.id).toBe("u1");
    });

    it("rejects admin restore after 60 days even when self-deleted", async () => {
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
        deletedUser({ deletedAt: daysAgo(61), deletedBy: "SELF" }),
      );
      await expect(
        UserService.restoreUser("u1", "admin-1", true),
      ).rejects.toThrow(/Restore window expired/);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("allows owner restore within 30 days only for self-deleted accounts", async () => {
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
        deletedUser({ deletedAt: daysAgo(29), deletedBy: "SELF" }),
      );
      await expect(
        UserService.restoreUser("u1", "u1", false),
      ).resolves.toMatchObject({ id: "u1" });

      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
        deletedUser({ deletedAt: daysAgo(31), deletedBy: "SELF" }),
      );
      await expect(
        UserService.restoreUser("u1", "u1", false),
      ).rejects.toThrow(/Restore window expired/);

      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(
        deletedUser({ deletedAt: daysAgo(1), deletedBy: "ADMIN" }),
      );
      await expect(
        UserService.restoreUser("u1", "u1", false),
      ).rejects.toThrow(/Admin-deleted accounts cannot be restored by the owner/);
    });

    it("rejects restoring an account that is not deleted", async () => {
      userRepo.findUserByIdIncludingDeleted.mockResolvedValue(activeUser);
      await expect(
        UserService.restoreUser("u1", "admin-1", true),
      ).rejects.toThrow(/Account is not deleted/);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });
  });
});
