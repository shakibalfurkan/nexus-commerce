import { BadRequestError, NotFoundError } from "@nexus/errors";
import { prisma } from "../../lib/prisma.js";
import * as AddressRepository from "../../repositories/shippingAddress.js";
import type { UpdateAddressRecord } from "../../repositories/shippingAddress.js";
import { requireActiveAccount } from "../users/activeAccount.js";
import {
  toAddressDTO,
  type AddressDTO,
  type CreateAddressInput,
  type UpdateAddressInput,
} from "./address.dto.js";
import type { PrismaTransaction } from "../../types/database.types.js";

const MAX_ADDRESSES_PER_USER = 10;

async function listAddresses(userId: string): Promise<AddressDTO[]> {
  await requireActiveAccount(userId);
  const addresses = await AddressRepository.listByUserId(userId);
  return addresses.map(toAddressDTO);
}

async function getAddress(userId: string, addressId: string): Promise<AddressDTO> {
  await requireActiveAccount(userId);
  const address = await AddressRepository.findOwnedById(addressId, userId);
  if (!address) {
    throw new NotFoundError("Shipping address not found", "id");
  }
  return toAddressDTO(address);
}

async function createAddress(
  userId: string,
  input: CreateAddressInput,
): Promise<AddressDTO> {
  await requireActiveAccount(userId);

  return prisma.$transaction(async (tx) => {
    const count = await AddressRepository.countByUserId(userId, tx);
    if (count >= MAX_ADDRESSES_PER_USER) {
      throw new BadRequestError(
        `A user can have at most ${MAX_ADDRESSES_PER_USER} shipping addresses`,
        "addresses",
      );
    }

    const makeDefault =
      count === 0 ||
      input.isDefault === true ||
      (await AddressRepository.findDefault(userId, tx)) === null;

    if (makeDefault) {
      await AddressRepository.unsetDefault(userId, tx);
    }

    const created = await AddressRepository.createAddress(
      {
        userId,
        label: input.label ?? null,
        recipientName: input.recipientName,
        phone: input.phone,
        street: input.street,
        apartment: input.apartment ?? null,
        city: input.city,
        state: input.state ?? null,
        postalCode: input.postalCode,
        country: input.country,
        isDefault: makeDefault,
      },
      tx,
    );

    return toAddressDTO(created);
  });
}

async function guardSingleDefault(
  userId: string,
  existingId: string,
  tx: PrismaTransaction,
): Promise<void> {
  const count = await AddressRepository.countByUserId(userId, tx);
  if (count <= 1) {
    throw new BadRequestError(
      "At least one shipping address must remain the default",
      "isDefault",
    );
  }
  const replacement = await AddressRepository.findDefaultReplacement(
    userId,
    existingId,
    tx,
  );
  if (!replacement) {
    throw new BadRequestError(
      "At least one shipping address must remain the default",
      "isDefault",
    );
  }
}

async function updateAddress(
  userId: string,
  addressId: string,
  input: UpdateAddressInput,
): Promise<AddressDTO> {
  await requireActiveAccount(userId);

  return prisma.$transaction(async (tx) => {
    const existing = await AddressRepository.findOwnedById(
      addressId,
      userId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Shipping address not found", "id");
    }

    const data: UpdateAddressRecord = {};
    if (input.label !== undefined) data.label = input.label;
    if (input.recipientName !== undefined) data.recipientName = input.recipientName;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.street !== undefined) data.street = input.street;
    if (input.apartment !== undefined) data.apartment = input.apartment;
    if (input.city !== undefined) data.city = input.city;
    if (input.state !== undefined) data.state = input.state;
    if (input.postalCode !== undefined) data.postalCode = input.postalCode;
    if (input.country !== undefined) data.country = input.country;

    if (input.isDefault === true) {
      await AddressRepository.unsetDefault(userId, tx, addressId);
      data.isDefault = true;
    } else if (input.isDefault === false) {
      if (existing.isDefault) {
        await guardSingleDefault(userId, addressId, tx);
        data.isDefault = false;
      } else {
        data.isDefault = false;
      }
    }

    const updated = await AddressRepository.updateAddress(
      addressId,
      data,
      tx,
    );

    if (input.isDefault === false && existing.isDefault) {
      const replacement = await AddressRepository.findDefaultReplacement(
        userId,
        addressId,
        tx,
      );
      if (replacement) {
        await AddressRepository.setDefault(replacement.id, tx);
      }
    }

    return toAddressDTO(updated);
  });
}

async function deleteAddress(
  userId: string,
  addressId: string,
): Promise<void> {
  await requireActiveAccount(userId);

  await prisma.$transaction(async (tx) => {
    const existing = await AddressRepository.findOwnedById(
      addressId,
      userId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Shipping address not found", "id");
    }

    await AddressRepository.deleteAddress(addressId, tx);

    if (existing.isDefault) {
      const replacement = await AddressRepository.findDefaultReplacement(
        userId,
        addressId,
        tx,
      );
      if (replacement) {
        await AddressRepository.setDefault(replacement.id, tx);
      }
    }
  });
}

async function findOwnedAddress(
  userId: string,
  addressId: string,
): Promise<AddressDTO | null> {
  const address = await AddressRepository.findOwnedById(addressId, userId);
  return address ? toAddressDTO(address) : null;
}

async function findDefaultAddress(userId: string): Promise<AddressDTO | null> {
  const address = await AddressRepository.findDefault(userId);
  return address ? toAddressDTO(address) : null;
}

export const AddressService = {
  listAddresses,
  getAddress,
  createAddress,
  updateAddress,
  deleteAddress,
  findOwnedAddress,
  findDefaultAddress,
};
