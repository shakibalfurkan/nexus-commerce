import crypto from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  inviteRepo,
  userRepo,
  auditMock,
  emitEventMock,
  triggerOutboxMock,
  provisionAccountMock,
  hashPasswordMock,
  authMock,
} = vi.hoisted(() => {
  const tx = { marker: "tx" };
  return {
    prismaMock: {
      tx,
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    },
    inviteRepo: {
      create: vi.fn(),
      findByTokenHash: vi.fn(),
      revokePendingByEmail: vi.fn(),
      markConsumed: vi.fn(),
    },
    userRepo: {
      existsByEmailIncludingDeleted: vi.fn(),
    },
    auditMock: { writeAuditLog: vi.fn() },
    emitEventMock: vi.fn(),
    triggerOutboxMock: vi.fn(),
    provisionAccountMock: vi.fn(),
    hashPasswordMock: vi.fn(async () => "hashed-password"),
    authMock: {
      assertClientSurface: vi.fn(),
      verifyCredentials: vi.fn(),
      completeLogin: vi.fn(),
    },
  };
});

vi.mock("../src/config/index.js", () => ({
  default: {
    bcrypt_salt_round: 4,
    admin_client_url: "http://localhost:5174",
    customer_client_url: "http://localhost:3000",
    seller_client_url: "http://localhost:5173",
    internal_service_secret: "internal-secret",
  },
}));
vi.mock("../src/lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../src/repositories/adminInvite.js", () => inviteRepo);
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/repositories/auditLog.js", () => auditMock);
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: emitEventMock }));
vi.mock("../src/events/outboxPoller.js", () => ({
  triggerOutbox: triggerOutboxMock,
}));
vi.mock("../src/modules/users/provisionAccount.js", () => ({
  provisionAccount: provisionAccountMock,
}));
vi.mock("../src/utils/passwordHandler.js", () => ({
  hashPassword: hashPasswordMock,
}));
vi.mock("../src/modules/auth/auth.service.js", () => ({ AuthService: authMock }));

import { AdminService } from "../src/modules/admin/admin.service.js";
import { AdminInviteStatus, UserRoles } from "../src/generated/prisma/enums.js";
import { AuthDomainEventTypes } from "@nexus/event-contracts";

const sha256 = (value: string) =>
  crypto.createHash("sha256").update(value).digest("hex");

describe("admin invites", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    userRepo.existsByEmailIncludingDeleted.mockResolvedValue(false);
    inviteRepo.revokePendingByEmail.mockResolvedValue(0);
    inviteRepo.create.mockResolvedValue({
      id: "invite-1",
      email: "new.admin@example.com",
    });
    inviteRepo.markConsumed.mockResolvedValue(true);
    provisionAccountMock.mockImplementation(
      async (input: { onProvisioned?: (tx: unknown) => Promise<void> }) => {
        await input.onProvisioned?.(prismaMock.tx);
        return { id: "created" };
      },
    );
  });

  describe("createInvite", () => {
    it("normalizes the email, stores only the token hash, expires in 24h and emails the raw link once", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));

      const result = await AdminService.createInvite(
        "  New.Admin@Example.COM ",
        "super-1",
      );

      expect(inviteRepo.revokePendingByEmail).toHaveBeenCalledWith(
        "new.admin@example.com",
        prismaMock.tx,
      );
      const createArg = inviteRepo.create.mock.calls[0]![0] as {
        email: string;
        tokenHash: string;
        invitedById: string;
        expiresAt: Date;
      };
      expect(createArg).toMatchObject({
        email: "new.admin@example.com",
        invitedById: "super-1",
        expiresAt: new Date("2026-12-20T10:00:00.000Z"),
      });
      expect(createArg.tokenHash).toMatch(/^[0-9a-f]{64}$/);

      expect(emitEventMock).toHaveBeenCalledWith(prismaMock.tx, {
        eventType: AuthDomainEventTypes.ADMIN_INVITE_CREATED,
        aggregateId: "invite-1",
        payload: {
          email: "new.admin@example.com",
          inviteLink: expect.stringMatching(
            /^http:\/\/localhost:5174\/accept-invite\?token=[0-9a-f]+$/,
          ),
          expiresAt: "2026-12-20T10:00:00.000Z",
        },
      });

      const link = (
        emitEventMock.mock.calls[0]![1] as {
          payload: { inviteLink: string };
        }
      ).payload.inviteLink;
      const rawToken = new URL(link).searchParams.get("token")!;
      expect(createArg.tokenHash).toBe(sha256(rawToken));
      expect(createArg.tokenHash).not.toBe(rawToken);

      expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
        prismaMock.tx,
        expect.objectContaining({
          action: "ADMIN_INVITE_CREATED",
          targetId: "invite-1",
          targetType: "AdminInvite",
        }),
      );
      expect(result).toEqual({
        id: "invite-1",
        email: "new.admin@example.com",
        expiresAt: "2026-12-20T10:00:00.000Z",
      });
      expect(triggerOutboxMock).toHaveBeenCalledTimes(1);
    });

    it("revokes pending invites for the same email before creating the replacement", async () => {
      inviteRepo.revokePendingByEmail.mockResolvedValue(2);

      await AdminService.createInvite("new.admin@example.com", "super-1");

      expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
        prismaMock.tx,
        expect.objectContaining({
          action: "ADMIN_INVITE_REVOKED",
          actorId: "super-1",
          targetId: "new.admin@example.com",
          targetType: "AdminInvite",
          metadata: { email: "new.admin@example.com", revokedCount: 2 },
        }),
      );
      expect(emitEventMock).toHaveBeenCalledTimes(1);
    });

    it("rejects an email that already belongs to any account, including deleted ones", async () => {
      userRepo.existsByEmailIncludingDeleted.mockResolvedValue(true);

      await expect(
        AdminService.createInvite("new.admin@example.com", "super-1"),
      ).rejects.toThrow(/already exists/);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(inviteRepo.create).not.toHaveBeenCalled();
      expect(emitEventMock).not.toHaveBeenCalled();
    });
  });

  describe("validateInvite", () => {
    const future = () => new Date(Date.now() + 60_000);

    it("reports a live pending invite without exposing the hash", async () => {
      inviteRepo.findByTokenHash.mockResolvedValue({
        id: "invite-1",
        email: "new.admin@example.com",
        status: AdminInviteStatus.PENDING,
        expiresAt: future(),
        tokenHash: "stored-hash",
      });

      const result = await AdminService.validateInvite("raw-token");

      expect(inviteRepo.findByTokenHash).toHaveBeenCalledWith(
        sha256("raw-token"),
      );
      expect(result).toEqual({
        valid: true,
        status: "PENDING",
        email: "new.admin@example.com",
        expiresAt: expect.any(String),
      });
      expect(JSON.stringify(result)).not.toContain("stored-hash");
    });

    it("reports consumed, expired, revoked and missing invites", async () => {
      inviteRepo.findByTokenHash.mockResolvedValue({
        status: AdminInviteStatus.CONSUMED,
        expiresAt: future(),
      });
      expect(await AdminService.validateInvite("t")).toEqual({
        valid: false,
        status: "CONSUMED",
      });

      inviteRepo.findByTokenHash.mockResolvedValue({
        id: "invite-1",
        email: "a@example.com",
        status: AdminInviteStatus.PENDING,
        expiresAt: new Date(Date.now() - 1000),
      });
      expect(await AdminService.validateInvite("t")).toEqual({
        valid: false,
        status: "INVALID",
      });

      inviteRepo.findByTokenHash.mockResolvedValue({
        status: AdminInviteStatus.REVOKED,
        expiresAt: future(),
      });
      expect(await AdminService.validateInvite("t")).toEqual({
        valid: false,
        status: "INVALID",
      });

      inviteRepo.findByTokenHash.mockResolvedValue(null);
      expect(await AdminService.validateInvite("t")).toEqual({
        valid: false,
        status: "INVALID",
      });
    });
  });

  describe("acceptInvite", () => {
    const pendingInvite = (overrides: Record<string, unknown> = {}) => ({
      id: "invite-1",
      email: "new.admin@example.com",
      status: AdminInviteStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      tokenHash: "stored-hash",
      ...overrides,
    });

    it("creates the admin and consumes the invite in one transaction, without issuing a session", async () => {
      inviteRepo.findByTokenHash.mockResolvedValue(pendingInvite());

      const result = await AdminService.acceptInvite(
        "raw-token",
        { password: "Str0ngPassword!", name: "  New Admin  " },
        "req-1",
      );

      expect(inviteRepo.findByTokenHash).toHaveBeenCalledWith(
        sha256("raw-token"),
      );
      const input = provisionAccountMock.mock.calls[0]![0] as {
        id: string;
        email: string;
        password: string;
        name: string;
        role: string[];
        actorId: string;
        termsAcceptedAt: Date;
        emailVerifiedAt: Date;
        ipAddress?: string;
      };
      expect(input).toMatchObject({
        email: "new.admin@example.com",
        password: "hashed-password",
        name: "New Admin",
        role: [UserRoles.ADMIN],
        actorId: input.id,
        termsAcceptedAt: expect.any(Date),
        emailVerifiedAt: expect.any(Date),
      });
      expect(input.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
      expect(input.termsAcceptedAt).toBeInstanceOf(Date);
      expect(input.emailVerifiedAt).toBeInstanceOf(Date);

      expect(inviteRepo.markConsumed).toHaveBeenCalledWith(
        "invite-1",
        input.id,
        prismaMock.tx,
      );
      expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
        prismaMock.tx,
        expect.objectContaining({
          actorId: input.id,
          action: "ADMIN_INVITE_CONSUMED",
          targetId: "invite-1",
          targetType: "AdminInvite",
        }),
      );
      expect(result).toEqual({ id: input.id, email: "new.admin@example.com" });
      expect(Object.keys(result).sort()).toEqual(["email", "id"]);
      expect(authMock.completeLogin).not.toHaveBeenCalled();
    });

    it("fails if another request consumed the invite first", async () => {
      inviteRepo.findByTokenHash.mockResolvedValue(pendingInvite());
      inviteRepo.markConsumed.mockResolvedValue(false);

      await expect(
        AdminService.acceptInvite(
          "raw-token",
          { password: "Str0ngPassword!", name: "New Admin" },
          "req-1",
        ),
      ).rejects.toThrow(/already been used/);
    });

    it("rejects missing, consumed, revoked and expired invites before provisioning", async () => {
      inviteRepo.findByTokenHash.mockResolvedValue(null);
      await expect(
        AdminService.acceptInvite(
          "t",
          { password: "Str0ngPassword!", name: "New Admin" },
          "req-1",
        ),
      ).rejects.toThrow(/no longer valid/);

      inviteRepo.findByTokenHash.mockResolvedValue(
        pendingInvite({ status: AdminInviteStatus.CONSUMED }),
      );
      await expect(
        AdminService.acceptInvite(
          "t",
          { password: "Str0ngPassword!", name: "New Admin" },
          "req-1",
        ),
      ).rejects.toThrow(/no longer valid/);

      inviteRepo.findByTokenHash.mockResolvedValue(
        pendingInvite({ status: AdminInviteStatus.REVOKED }),
      );
      await expect(
        AdminService.acceptInvite(
          "t",
          { password: "Str0ngPassword!", name: "New Admin" },
          "req-1",
        ),
      ).rejects.toThrow(/no longer valid/);

      inviteRepo.findByTokenHash.mockResolvedValue(
        pendingInvite({ expiresAt: new Date(Date.now() - 1000) }),
      );
      await expect(
        AdminService.acceptInvite(
          "t",
          { password: "Str0ngPassword!", name: "New Admin" },
          "req-1",
        ),
      ).rejects.toThrow(/expired/);

      expect(provisionAccountMock).not.toHaveBeenCalled();
      expect(inviteRepo.markConsumed).not.toHaveBeenCalled();
    });

    it("rejects acceptance if the invite email now belongs to an account", async () => {
      inviteRepo.findByTokenHash.mockResolvedValue(pendingInvite());
      userRepo.existsByEmailIncludingDeleted.mockResolvedValue(true);

      await expect(
        AdminService.acceptInvite(
          "raw-token",
          { password: "Str0ngPassword!", name: "New Admin" },
          "req-1",
        ),
      ).rejects.toThrow(/already exists/);
      expect(provisionAccountMock).not.toHaveBeenCalled();
      expect(inviteRepo.markConsumed).not.toHaveBeenCalled();
    });
  });
});
