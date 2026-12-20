import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, addressRepo, userRepo } = vi.hoisted(() => {
  const tx = { marker: "tx" };
  return {
    prismaMock: {
      tx,
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    },
    addressRepo: {
      createAddress: vi.fn(),
      listByUserId: vi.fn(),
      countByUserId: vi.fn(),
      findOwnedById: vi.fn(),
      findDefault: vi.fn(),
      unsetDefault: vi.fn(),
      findDefaultReplacement: vi.fn(),
      setDefault: vi.fn(),
      updateAddress: vi.fn(),
      deleteAddress: vi.fn(),
    },
    userRepo: {
      findUserByIdIncludingDeleted: vi.fn(),
    },
  };
});

vi.mock("../src/lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../src/repositories/shippingAddress.js", () => addressRepo);
vi.mock("../src/repositories/user.js", () => userRepo);

import { AddressService } from "../src/modules/addresses/address.service.js";
import { AddressValidation } from "../src/modules/addresses/address.validation.js";
import { UserRoles } from "../src/generated/prisma/enums.js";

const userId = "11111111-1111-4111-8111-111111111111";
const addressId = "22222222-2222-4222-8222-222222222222";
const otherAddressId = "33333333-3333-4333-8333-333333333333";

const activeUser = {
  id: userId,
  email: "user@example.com",
  role: [UserRoles.CUSTOMER],
  suspendedAt: null,
  deletedAt: null,
};

const createdAt = new Date("2026-01-01T00:00:00.000Z");
const updatedAt = new Date("2026-01-02T00:00:00.000Z");

function addressRow(overrides: Record<string, unknown> = {}) {
  return {
    id: addressId,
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
    isDefault: false,
    createdAt,
    updatedAt,
    ...overrides,
  };
}

const validCreateInput = {
  recipientName: "Ada Lovelace",
  phone: "+15551234567",
  street: "1 Analytical Engine Way",
  city: "London",
  postalCode: "SW1A 1AA",
  country: "GB",
};

describe("address validation", () => {
  it("normalizes the country code and applies defaults/optional fields", () => {
    const parsed = AddressValidation.createAddressSchema.parse({
      body: {
        ...validCreateInput,
        country: " gb ",
        label: "  Home  ",
        apartment: null,
      },
    });

    expect(parsed.body).toMatchObject({
      country: "GB",
      label: "Home",
      apartment: null,
    });
    expect(parsed.body).not.toHaveProperty("isDefault");
  });

  it("rejects invalid country codes, phones, extra fields and missing required fields", () => {
    expect(() =>
      AddressValidation.createAddressSchema.parse({
        body: { ...validCreateInput, country: "USA" },
      }),
    ).toThrow();

    expect(() =>
      AddressValidation.createAddressSchema.parse({
        body: { ...validCreateInput, phone: "123" },
      }),
    ).toThrow();

    expect(() =>
      AddressValidation.createAddressSchema.parse({
        body: { ...validCreateInput, hacker: true },
      }),
    ).toThrow();

    const { recipientName: _omitted, ...missing } = validCreateInput;
    void _omitted;
    expect(() =>
      AddressValidation.createAddressSchema.parse({ body: missing }),
    ).toThrow();
  });

  it("requires a valid UUID and at least one valid update field", () => {
    expect(() =>
      AddressValidation.updateAddressSchema.parse({
        params: { id: "not-a-uuid" },
        body: { city: "Paris" },
      }),
    ).toThrow();

    expect(() =>
      AddressValidation.updateAddressSchema.parse({
        params: { id: addressId },
        body: {},
      }),
    ).toThrow();

    expect(() =>
      AddressValidation.updateAddressSchema.parse({
        params: { id: addressId },
        body: { isDefault: true, hack: 1 },
      }),
    ).toThrow();

    const parsed = AddressValidation.updateAddressSchema.parse({
      params: { id: addressId },
      body: { isDefault: false, label: null },
    });
    expect(parsed.body).toEqual({ isDefault: false, label: null });
  });
});

describe("address service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(activeUser);
    addressRepo.countByUserId.mockResolvedValue(0);
    addressRepo.findDefault.mockResolvedValue(null);
    addressRepo.unsetDefault.mockResolvedValue(undefined);
    addressRepo.setDefault.mockResolvedValue(undefined);
    addressRepo.deleteAddress.mockResolvedValue(undefined);
    addressRepo.listByUserId.mockResolvedValue([]);
    addressRepo.createAddress.mockImplementation(
      async (data: Record<string, unknown>) =>
        addressRow({ ...data, id: addressId, isDefault: data.isDefault }),
    );
    addressRepo.updateAddress.mockImplementation(
      async (id: string, data: Record<string, unknown>) =>
        addressRow({ ...data, id }),
    );
  });

  it("lists only the caller's addresses and maps DTO timestamps", async () => {
    addressRepo.listByUserId.mockResolvedValue([
      addressRow({ isDefault: true }),
    ]);

    const result = await AddressService.listAddresses(userId);

    expect(addressRepo.listByUserId).toHaveBeenCalledWith(userId);
    expect(result).toEqual([
      {
        id: addressId,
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
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
      },
    ]);
  });

  it("looks up a single address scoped to the owner and 404s foreign addresses", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow());

    const result = await AddressService.getAddress(userId, addressId);
    expect(addressRepo.findOwnedById).toHaveBeenCalledWith(addressId, userId);
    expect(result.id).toBe(addressId);

    addressRepo.findOwnedById.mockResolvedValue(null);
    await expect(
      AddressService.getAddress(userId, otherAddressId),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("creates the first address as default inside a transaction", async () => {
    const result = await AddressService.createAddress(userId, validCreateInput);

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(addressRepo.countByUserId).toHaveBeenCalledWith(
      userId,
      prismaMock.tx,
    );
    expect(addressRepo.unsetDefault).toHaveBeenCalledWith(
      userId,
      prismaMock.tx,
    );
    expect(addressRepo.createAddress).toHaveBeenCalledWith(
      {
        userId,
        label: null,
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
      prismaMock.tx,
    );
    expect(result.isDefault).toBe(true);
  });

  it("honors an explicit isDefault request by unsetting the previous default", async () => {
    addressRepo.countByUserId.mockResolvedValue(2);
    addressRepo.findDefault.mockResolvedValue(addressRow({ isDefault: true }));

    await AddressService.createAddress(userId, {
      ...validCreateInput,
      isDefault: true,
    });

    expect(addressRepo.unsetDefault).toHaveBeenCalledWith(
      userId,
      prismaMock.tx,
    );
    expect(addressRepo.createAddress.mock.calls[0]![0]).toMatchObject({
      isDefault: true,
    });
  });

  it("creates non-default addresses when a default already exists", async () => {
    addressRepo.countByUserId.mockResolvedValue(2);
    addressRepo.findDefault.mockResolvedValue(addressRow({ isDefault: true }));

    const result = await AddressService.createAddress(userId, validCreateInput);

    expect(addressRepo.unsetDefault).not.toHaveBeenCalled();
    expect(addressRepo.createAddress.mock.calls[0]![0]).toMatchObject({
      isDefault: false,
    });
    expect(result.isDefault).toBe(false);
  });

  it("promotes a new address to default if no existing default is found", async () => {
    addressRepo.countByUserId.mockResolvedValue(3);
    addressRepo.findDefault.mockResolvedValue(null);

    await AddressService.createAddress(userId, validCreateInput);

    expect(addressRepo.unsetDefault).toHaveBeenCalledWith(
      userId,
      prismaMock.tx,
    );
    expect(addressRepo.createAddress.mock.calls[0]![0]).toMatchObject({
      isDefault: true,
    });
  });

  it("rejects creating more than 10 addresses per user", async () => {
    addressRepo.countByUserId.mockResolvedValue(10);

    await expect(
      AddressService.createAddress(userId, validCreateInput),
    ).rejects.toThrow(/at most 10/);
    expect(addressRepo.createAddress).not.toHaveBeenCalled();
    expect(addressRepo.unsetDefault).not.toHaveBeenCalled();
  });

  it("updates only the caller's address and never changes ownership", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow());

    await AddressService.updateAddress(userId, addressId, {
      recipientName: "  Grace Hopper ",
      label: null,
    });

    expect(addressRepo.findOwnedById).toHaveBeenCalledWith(
      addressId,
      userId,
      prismaMock.tx,
    );
    expect(addressRepo.updateAddress).toHaveBeenCalledWith(
      addressId,
      { recipientName: "  Grace Hopper ", label: null },
      prismaMock.tx,
    );

    addressRepo.findOwnedById.mockResolvedValue(null);
    await expect(
      AddressService.updateAddress(userId, otherAddressId, { city: "Paris" }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(addressRepo.updateAddress).toHaveBeenCalledTimes(1);
  });

  it("moves the default flag when updating isDefault=true", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow({ isDefault: false }));

    const result = await AddressService.updateAddress(userId, addressId, {
      isDefault: true,
      city: "Cambridge",
    });

    expect(addressRepo.unsetDefault).toHaveBeenCalledWith(
      userId,
      prismaMock.tx,
      addressId,
    );
    expect(addressRepo.updateAddress).toHaveBeenCalledWith(
      addressId,
      { city: "Cambridge", isDefault: true },
      prismaMock.tx,
    );
    expect(addressRepo.findDefaultReplacement).not.toHaveBeenCalled();
    expect(addressRepo.setDefault).not.toHaveBeenCalled();
    expect(result.isDefault).toBe(true);
  });

  it("promotes a replacement when the current default is unset, keeping exactly one default", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow({ isDefault: true }));
    addressRepo.countByUserId.mockResolvedValue(2);
    addressRepo.findDefaultReplacement.mockResolvedValue(
      addressRow({ id: otherAddressId, isDefault: false }),
    );

    const result = await AddressService.updateAddress(userId, addressId, {
      isDefault: false,
    });

    expect(addressRepo.findDefaultReplacement).toHaveBeenCalledWith(
      userId,
      addressId,
      prismaMock.tx,
    );
    expect(addressRepo.updateAddress).toHaveBeenCalledWith(
      addressId,
      { isDefault: false },
      prismaMock.tx,
    );
    expect(addressRepo.setDefault).toHaveBeenCalledWith(
      otherAddressId,
      prismaMock.tx,
    );
    expect(result.isDefault).toBe(false);
  });

  it("rejects unsetting the only remaining default", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow({ isDefault: true }));
    addressRepo.countByUserId.mockResolvedValue(1);

    await expect(
      AddressService.updateAddress(userId, addressId, { isDefault: false }),
    ).rejects.toThrow(/At least one shipping address must remain the default/);
    expect(addressRepo.updateAddress).not.toHaveBeenCalled();
    expect(addressRepo.setDefault).not.toHaveBeenCalled();
  });

  it("allows isDefault=false on a non-default address without touching other addresses", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow({ isDefault: false }));

    await AddressService.updateAddress(userId, addressId, { isDefault: false });

    expect(addressRepo.updateAddress).toHaveBeenCalledWith(
      addressId,
      { isDefault: false },
      prismaMock.tx,
    );
    expect(addressRepo.setDefault).not.toHaveBeenCalled();
  });

  it("deletes an owned address and promotes a replacement when deleting the default", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow({ isDefault: true }));
    addressRepo.findDefaultReplacement.mockResolvedValue(
      addressRow({ id: otherAddressId }),
    );

    await AddressService.deleteAddress(userId, addressId);

    expect(addressRepo.deleteAddress).toHaveBeenCalledWith(
      addressId,
      prismaMock.tx,
    );
    expect(addressRepo.setDefault).toHaveBeenCalledWith(
      otherAddressId,
      prismaMock.tx,
    );
  });

  it("does not promote anything when deleting a non-default or the last address", async () => {
    addressRepo.findOwnedById.mockResolvedValue(addressRow({ isDefault: false }));
    await AddressService.deleteAddress(userId, addressId);
    expect(addressRepo.findDefaultReplacement).not.toHaveBeenCalled();
    expect(addressRepo.setDefault).not.toHaveBeenCalled();

    vi.clearAllMocks();
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(activeUser);
    addressRepo.findOwnedById.mockResolvedValue(addressRow({ isDefault: true }));
    addressRepo.findDefaultReplacement.mockResolvedValue(null);

    await AddressService.deleteAddress(userId, addressId);

    expect(addressRepo.deleteAddress).toHaveBeenCalledWith(
      addressId,
      prismaMock.tx,
    );
    expect(addressRepo.setDefault).not.toHaveBeenCalled();
  });

  it("rejects deleting or updating an address owned by someone else", async () => {
    addressRepo.findOwnedById.mockResolvedValue(null);

    await expect(
      AddressService.deleteAddress(userId, otherAddressId),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(addressRepo.deleteAddress).not.toHaveBeenCalled();
  });

  it("blocks suspended and deleted accounts on every address operation", async () => {
    const suspended = {
      ...activeUser,
      suspendedAt: "2026-12-01T00:00:00.000Z",
    };
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(suspended);

    const operations = [
      () => AddressService.listAddresses(userId),
      () => AddressService.getAddress(userId, addressId),
      () => AddressService.createAddress(userId, validCreateInput),
      () => AddressService.updateAddress(userId, addressId, { city: "Paris" }),
      () => AddressService.deleteAddress(userId, addressId),
    ];

    for (const operation of operations) {
      await expect(operation()).rejects.toThrow("ACCOUNT_SUSPENDED");
    }

    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...activeUser,
      deletedAt: "2026-12-01T00:00:00.000Z",
    });
    for (const operation of operations) {
      await expect(operation()).rejects.toThrow("Invalid account");
    }

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(addressRepo.listByUserId).not.toHaveBeenCalled();
    expect(addressRepo.findOwnedById).not.toHaveBeenCalled();
    expect(addressRepo.createAddress).not.toHaveBeenCalled();
    expect(addressRepo.updateAddress).not.toHaveBeenCalled();
    expect(addressRepo.deleteAddress).not.toHaveBeenCalled();
  });
});
