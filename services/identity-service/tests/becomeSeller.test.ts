import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, userRepo, auditMock, emitEventMock, triggerOutboxMock } =
  vi.hoisted(() => {
    const tx = { marker: "tx" };
    return {
      prismaMock: {
        tx,
        $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
      },
      userRepo: {
        addRole: vi.fn(),
        findUserById: vi.fn(),
        findUserByIdIncludingDeleted: vi.fn(),
      },
      auditMock: { writeAuditLog: vi.fn() },
      emitEventMock: vi.fn(),
      triggerOutboxMock: vi.fn(),
    };
  });

vi.mock("../src/config/index.js", () => ({
  default: {
    bcrypt_salt_round: 4,
    internal_service_secret: "internal-secret",
    jwt: {
      access_token_secret: "access-secret",
      access_token_expires_in: "15m",
      refresh_token_secret: "refresh-secret",
      refresh_token_expires_in: "7d",
      password_reset_token_secret: "reset-secret",
      password_reset_token_expires_in: "15m",
    },
    customer_client_url: "http://localhost:3000",
    seller_client_url: "http://localhost:5173",
    admin_client_url: "http://localhost:5174",
    allowed_origins: [],
    outbox: { sweep_interval_ms: 1200000 },
    serviceName: "identity-service",
    node_env: "test",
  },
}));
vi.mock("../src/lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/repositories/auditLog.js", () => auditMock);
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: emitEventMock }));
vi.mock("../src/events/outboxPoller.js", () => ({
  triggerOutbox: triggerOutboxMock,
}));
vi.mock("../src/modules/auth/auth.service.js", () => ({
  AuthService: {
    assertClientSurface: vi.fn(),
    verifyCredentials: vi.fn(),
    completeLogin: vi.fn(),
    registerSelfService: vi.fn(),
  },
}));

import { CustomerService } from "../src/modules/customer/customer.service.js";
import { CustomerValidation } from "../src/modules/customer/customer.validation.js";
import { UserRoles } from "../src/generated/prisma/enums.js";

const activeUser = {
  id: "user-1",
  email: "fresh@example.com",
  role: [UserRoles.CUSTOMER],
  suspendedAt: null,
  deletedAt: null,
};

describe("become seller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(activeUser);
    userRepo.findUserById.mockResolvedValue({
      ...activeUser,
      role: [UserRoles.CUSTOMER, UserRoles.SELLER],
    });
  });

  it("requires the seller-terms checkbox at the Zod boundary", () => {
    expect(() =>
      CustomerValidation.becomeSellerSchema.parse({
        body: { acceptSellerTerms: false },
      }),
    ).toThrow(/Seller Terms/);
    expect(() =>
      CustomerValidation.becomeSellerSchema.parse({ body: {} }),
    ).toThrow();
  });

  it("adds SELLER, writes the audit log and outbox event in one transaction", async () => {
    const result = await CustomerService.becomeSeller(
      { acceptSellerTerms: true },
      "user-1",
    );

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(userRepo.addRole).toHaveBeenCalledWith(
      "user-1",
      UserRoles.SELLER,
      prismaMock.tx,
    );
    expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
      prismaMock.tx,
      expect.objectContaining({
        actorId: "user-1",
        action: "user.became_seller",
        targetId: "user-1",
        targetType: "User",
        oldValues: { role: [UserRoles.CUSTOMER] },
        newValues: { role: [UserRoles.CUSTOMER, UserRoles.SELLER] },
        metadata: { acceptSellerTerms: true },
      }),
    );
    expect(emitEventMock).toHaveBeenCalledWith(prismaMock.tx, {
      eventType: "user.seller.role.attached",
      aggregateId: "user-1",
      payload: { userId: "user-1", email: "fresh@example.com" },
    });
    expect(triggerOutboxMock).toHaveBeenCalledTimes(1);
    expect(result.role).toEqual([UserRoles.CUSTOMER, UserRoles.SELLER]);
  });

  it("uses the fresh database email rather than a stale token email", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...activeUser,
      email: "changed@example.com",
    });

    await CustomerService.becomeSeller(
      { acceptSellerTerms: true },
      "user-1",
    );

    expect(emitEventMock).toHaveBeenCalledWith(
      prismaMock.tx,
      expect.objectContaining({
        payload: { userId: "user-1", email: "changed@example.com" },
      }),
    );
  });

  it("rejects suspended and deleted accounts before mutating roles", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...activeUser,
      suspendedAt: new Date().toISOString(),
    });
    await expect(
      CustomerService.becomeSeller({ acceptSellerTerms: true }, "user-1"),
    ).rejects.toThrow("ACCOUNT_SUSPENDED");

    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...activeUser,
      deletedAt: new Date().toISOString(),
    });
    await expect(
      CustomerService.becomeSeller({ acceptSellerTerms: true }, "user-1"),
    ).rejects.toThrow("Invalid account");

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(userRepo.addRole).not.toHaveBeenCalled();
  });

  it("rejects an account that already has SELLER or holds an admin role", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...activeUser,
      role: [UserRoles.CUSTOMER, UserRoles.SELLER],
    });
    await expect(
      CustomerService.becomeSeller({ acceptSellerTerms: true }, "user-1"),
    ).rejects.toThrow(/already has the seller role/);

    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...activeUser,
      role: [UserRoles.ADMIN],
    });
    await expect(
      CustomerService.becomeSeller({ acceptSellerTerms: true }, "user-1"),
    ).rejects.toThrow(/Admin identities/);

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
