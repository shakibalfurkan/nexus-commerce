import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  userRepo,
  auditMock,
  emitEventMock,
  triggerOutboxMock,
} = vi.hoisted(() => {
  const tx = { marker: "tx" };
  return {
    prismaMock: {
      tx,
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    },
    userRepo: {
      findUserByIdIncludingDeleted: vi.fn(),
      existsByEmailIncludingDeleted: vi.fn(),
      createUser: vi.fn(),
      findUserById: vi.fn(),
    },
    auditMock: { writeAuditLog: vi.fn() },
    emitEventMock: vi.fn(),
    triggerOutboxMock: vi.fn(),
  };
});

vi.mock("../src/lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/repositories/auditLog.js", () => auditMock);
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: emitEventMock }));
vi.mock("../src/events/outboxPoller.js", () => ({
  triggerOutbox: triggerOutboxMock,
}));

import { provisionAccount } from "../src/modules/users/provisionAccount.js";
import { UserRoles } from "../src/generated/prisma/enums.js";
import { UserDomainEventTypes } from "@nexus/event-contracts";

const baseInput = {
  id: "u1",
  email: "user@example.com",
  password: "hashed-password",
  name: "Ada Lovelace",
  role: [UserRoles.CUSTOMER],
  actorId: "system",
  termsAcceptedAt: new Date("2026-01-01T00:00:00.000Z"),
  emailVerifiedAt: null,
  marketingConsentAt: new Date("2026-01-02T00:00:00.000Z"),
};

const provisionedUser = {
  id: "u1",
  email: "user@example.com",
  name: "Ada Lovelace",
  role: [UserRoles.CUSTOMER],
};

describe("provisionAccount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(null);
    userRepo.existsByEmailIncludingDeleted.mockResolvedValue(false);
    userRepo.findUserById.mockResolvedValue(provisionedUser);
  });

  it("creates the account, runs onProvisioned, audits and emits in one transaction", async () => {
    const onProvisioned = vi.fn(async () => undefined);

    const result = await provisionAccount({ ...baseInput, onProvisioned });

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(userRepo.createUser).toHaveBeenCalledWith(
      {
        id: "u1",
        email: "user@example.com",
        password: "hashed-password",
        name: "Ada Lovelace",
        role: [UserRoles.CUSTOMER],
        termsAcceptedAt: baseInput.termsAcceptedAt,
        emailVerifiedAt: null,
        marketingConsentAt: baseInput.marketingConsentAt,
        avatar: null,
      },
      prismaMock.tx,
    );
    expect(onProvisioned).toHaveBeenCalledWith(prismaMock.tx);
    expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
      prismaMock.tx,
      expect.objectContaining({
        actorId: "system",
        action: "USER_CREATED",
        targetId: "u1",
        targetType: "User",
        newValues: {
          email: "user@example.com",
          name: "Ada Lovelace",
          role: [UserRoles.CUSTOMER],
        },
      }),
    );
    expect(emitEventMock).toHaveBeenCalledWith(prismaMock.tx, {
      eventType: UserDomainEventTypes.USER_REGISTERED,
      aggregateId: "u1",
      payload: {
        userId: "u1",
        email: "user@example.com",
        name: "Ada Lovelace",
        roles: [UserRoles.CUSTOMER],
        createdAt: expect.any(String),
      },
    });
    expect(triggerOutboxMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual(provisionedUser);
  });

  it("honors an auditAction override", async () => {
    await provisionAccount({
      ...baseInput,
      actorId: "system",
      auditAction: "SUPER_ADMIN_BOOTSTRAPPED",
    });

    expect(auditMock.writeAuditLog).toHaveBeenCalledWith(
      prismaMock.tx,
      expect.objectContaining({ action: "SUPER_ADMIN_BOOTSTRAPPED" }),
    );
  });

  it("is idempotent by id and skips duplicate email work", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(provisionedUser);

    const result = await provisionAccount(baseInput);

    expect(result).toEqual(provisionedUser);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(userRepo.createUser).not.toHaveBeenCalled();
    expect(triggerOutboxMock).not.toHaveBeenCalled();
  });

  it("rejects an email already used by any account, including deleted ones", async () => {
    userRepo.existsByEmailIncludingDeleted.mockResolvedValue(true);

    await expect(provisionAccount(baseInput)).rejects.toThrow(/already exists/);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(userRepo.createUser).not.toHaveBeenCalled();
  });

  it("propagates a failure inside onProvisioned without auditing/emitting", async () => {
    const onProvisioned = vi.fn(async () => {
      throw new Error("invite already consumed");
    });

    await expect(
      provisionAccount({ ...baseInput, onProvisioned }),
    ).rejects.toThrow("invite already consumed");
    expect(userRepo.createUser).toHaveBeenCalled();
    expect(auditMock.writeAuditLog).not.toHaveBeenCalled();
    expect(emitEventMock).not.toHaveBeenCalled();
    expect(triggerOutboxMock).not.toHaveBeenCalled();
  });

  it("fails with InternalServerError if the created user cannot be reloaded", async () => {
    userRepo.findUserById.mockResolvedValue(null);

    await expect(provisionAccount(baseInput)).rejects.toMatchObject({
      statusCode: 500,
      message: "Account provisioning failed",
    });
  });
});
