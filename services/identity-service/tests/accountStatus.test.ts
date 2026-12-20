import { beforeEach, describe, expect, it, vi } from "vitest";

const { userRepo, addressRepo } = vi.hoisted(() => ({
  userRepo: {
    findUserById: vi.fn(),
    findUserByIdIncludingDeleted: vi.fn(),
  },
  addressRepo: {
    findDefault: vi.fn(),
  },
}));

vi.mock("../src/lib/prisma.js", () => ({
  prisma: { $transaction: vi.fn() },
}));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/repositories/shippingAddress.js", () => addressRepo);
vi.mock("../src/repositories/auditLog.js", () => ({ writeAuditLog: vi.fn() }));
vi.mock("../src/repositories/refreshToken.js", () => ({
  revokeAllRefreshTokens: vi.fn(),
}));
vi.mock("@nexus/kafka", () => ({ emitDomainEvent: vi.fn() }));
vi.mock("../src/events/outboxPoller.js", () => ({ triggerOutbox: vi.fn() }));

import { UserService } from "../src/modules/users/user.service.js";

const userId = "11111111-1111-4111-8111-111111111111";
const address = {
  id: "22222222-2222-4222-8222-222222222222",
  userId,
  label: "Home",
  recipientName: "Ada Lovelace",
  phone: "+15551234567",
  street: "1 Analytical Engine Way",
  apartment: null,
  city: "London",
  state: null,
  postalCode: "SW1A 1AA",
  country: "GB",
  isDefault: true,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z"),
};

describe("account status snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns fresh verification/suspension/deletion state with the default address snapshot", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      id: userId,
      emailVerifiedAt: "2026-01-03T00:00:00.000Z",
      suspendedAt: null,
      deletedAt: null,
    });
    addressRepo.findDefault.mockResolvedValue(address);

    const result = await UserService.getAccountStatus(userId);

    expect(userRepo.findUserByIdIncludingDeleted).toHaveBeenCalledWith(userId);
    expect(addressRepo.findDefault).toHaveBeenCalledWith(userId);
    expect(result).toEqual({
      userId,
      emailVerifiedAt: "2026-01-03T00:00:00.000Z",
      suspendedAt: null,
      deletedAt: null,
      shippingAddress: {
        id: address.id,
        label: "Home",
        recipientName: "Ada Lovelace",
        phone: "+15551234567",
        street: "1 Analytical Engine Way",
        apartment: null,
        city: "London",
        state: null,
        postalCode: "SW1A 1AA",
        country: "GB",
        isDefault: true,
      },
    });
  });

  it("includes deleted/suspended accounts so callers can fail closed", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      id: userId,
      emailVerifiedAt: null,
      suspendedAt: "2026-02-01T00:00:00.000Z",
      deletedAt: "2026-02-02T00:00:00.000Z",
    });
    addressRepo.findDefault.mockResolvedValue(null);

    await expect(UserService.getAccountStatus(userId)).resolves.toEqual({
      userId,
      emailVerifiedAt: null,
      suspendedAt: "2026-02-01T00:00:00.000Z",
      deletedAt: "2026-02-02T00:00:00.000Z",
      shippingAddress: null,
    });
  });

  it("returns null for unknown accounts without querying addresses", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(null);

    await expect(UserService.getAccountStatus(userId)).resolves.toBeNull();
    expect(addressRepo.findDefault).not.toHaveBeenCalled();
  });
});
