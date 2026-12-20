import { prisma } from "../lib/prisma.js";
import type { PrismaTransaction } from "../types/database.types.js";
import type { ShippingAddress } from "../generated/prisma/client.js";

export interface CreateAddressRecord {
  userId: string;
  label?: string | null;
  recipientName: string;
  phone: string;
  street: string;
  apartment?: string | null;
  city: string;
  state?: string | null;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export type UpdateAddressRecord = Partial<
  Omit<CreateAddressRecord, "userId">
>;

export async function createAddress(
  data: CreateAddressRecord,
  tx?: PrismaTransaction,
): Promise<ShippingAddress> {
  const client = tx ?? prisma;
  return client.shippingAddress.create({
    data: {
      userId: data.userId,
      label: data.label ?? null,
      recipientName: data.recipientName,
      phone: data.phone,
      street: data.street,
      apartment: data.apartment ?? null,
      city: data.city,
      state: data.state ?? null,
      postalCode: data.postalCode,
      country: data.country,
      isDefault: data.isDefault,
    },
  });
}

export async function listByUserId(
  userId: string,
  tx?: PrismaTransaction,
): Promise<ShippingAddress[]> {
  const client = tx ?? prisma;
  return client.shippingAddress.findMany({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
}

export async function countByUserId(
  userId: string,
  tx?: PrismaTransaction,
): Promise<number> {
  const client = tx ?? prisma;
  return client.shippingAddress.count({ where: { userId } });
}

export async function findOwnedById(
  id: string,
  userId: string,
  tx?: PrismaTransaction,
): Promise<ShippingAddress | null> {
  const client = tx ?? prisma;
  return client.shippingAddress.findFirst({
    where: { id, userId },
  });
}

export async function findDefault(
  userId: string,
  tx?: PrismaTransaction,
): Promise<ShippingAddress | null> {
  const client = tx ?? prisma;
  return client.shippingAddress.findFirst({
    where: { userId, isDefault: true },
  });
}

export async function unsetDefault(
  userId: string,
  tx?: PrismaTransaction,
  excludeId?: string,
): Promise<void> {
  const client = tx ?? prisma;
  await client.shippingAddress.updateMany({
    where: {
      userId,
      isDefault: true,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    data: { isDefault: false },
  });
}

export async function findDefaultReplacement(
  userId: string,
  excludeId: string,
  tx?: PrismaTransaction,
): Promise<ShippingAddress | null> {
  const client = tx ?? prisma;
  return client.shippingAddress.findFirst({
    where: { userId, id: { not: excludeId } },
    orderBy: { createdAt: "asc" },
  });
}

export async function setDefault(
  id: string,
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;
  await client.shippingAddress.update({
    where: { id },
    data: { isDefault: true },
  });
}

export async function updateAddress(
  id: string,
  data: UpdateAddressRecord,
  tx?: PrismaTransaction,
): Promise<ShippingAddress> {
  const client = tx ?? prisma;
  return client.shippingAddress.update({
    where: { id },
    data,
  });
}

export async function deleteAddress(
  id: string,
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;
  await client.shippingAddress.delete({ where: { id } });
}
