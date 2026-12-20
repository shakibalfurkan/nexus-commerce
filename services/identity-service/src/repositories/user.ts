import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import type { PrismaTransaction } from "../types/database.types.js";
import {
  toUserResponseDTO,
  type CreateUserRecordInput,
  type UserResponseDTO,
} from "../modules/users/user.dto.js";
import { UserRoles } from "../generated/prisma/enums.js";
import type { User } from "../generated/prisma/client.js";

const activeUserFilter = { deletedAt: null };

export async function createUser(
  data: CreateUserRecordInput,
  tx?: PrismaTransaction,
): Promise<UserResponseDTO> {
  const client = tx ?? prisma;

  const user = await client.user.create({
    data: {
      id: data.id,
      email: data.email,
      passwordHash: data.password,
      name: data.name,
      role: data.role,
      termsAcceptedAt: data.termsAcceptedAt,
      emailVerifiedAt: data.emailVerifiedAt ?? null,
      marketingConsentAt: data.marketingConsentAt ?? null,
      avatar: data.avatar ?? null,
    },
  });

  return toUserResponseDTO(user);
}

export async function addRole(
  id: string,
  role: UserRoles,
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;

  await client.user.update({
    where: { id },
    data: { role: { push: role } },
  });
}

export async function findUserByIdIncludingDeleted(
  id: string,
): Promise<UserResponseDTO | null> {
  const user = await prisma.user.findUnique({ where: { id } });
  return user ? toUserResponseDTO(user) : null;
}

export async function findUserById(
  id: string,
): Promise<UserResponseDTO | null> {
  const user = await prisma.user.findUnique({
    where: { id, ...activeUserFilter },
  });

  return user ? toUserResponseDTO(user) : null;
}

export async function findUserByEmail(
  email: string,
): Promise<UserResponseDTO | null> {
  const user = await prisma.user.findUnique({
    where: { email, ...activeUserFilter },
  });

  return user ? toUserResponseDTO(user) : null;
}

export async function findUserByEmailIncludingDeleted(
  email: string,
): Promise<UserResponseDTO | null> {
  const user = await prisma.user.findUnique({ where: { email } });
  return user ? toUserResponseDTO(user) : null;
}

export async function existsByEmailIncludingDeleted(
  email: string,
): Promise<boolean> {
  const count = await prisma.user.count({ where: { email } });
  return count > 0;
}

export async function softDeleteUser(
  id: string,
  deletedBy: "SELF" | "ADMIN" = "SELF",
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;

  await client.user.update({
    where: { id },
    data: { deletedAt: new Date(), deletedBy },
  });
}

/**
 * Permanent removal anonymizes personal data instead of deleting the row.
 * Audit history and any order references keep the stable user id; the original
 * email is released only after this explicit, SUPER_ADMIN-only action.
 */
export async function anonymizeUser(
  id: string,
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;

  await client.shippingAddress.deleteMany({ where: { userId: id } });
  await client.user.update({
    where: { id },
    data: {
      email: `deleted-${id}@anonymized.invalid`,
      name: "Deleted user",
      passwordHash: crypto.randomUUID(),
      avatar: null,
      emailVerifiedAt: null,
      marketingConsentAt: null,
      suspendedAt: null,
      suspensionReason: null,
      lastLoginAt: null,
      deletedAt: new Date(),
      deletedBy: "ADMIN",
    },
  });
}

export async function restoreUser(
  id: string,
  tx?: PrismaTransaction,
): Promise<UserResponseDTO> {
  const client = tx ?? prisma;
  const user = await client.user.update({
    where: { id },
    data: { deletedAt: null, deletedBy: null },
  });

  return toUserResponseDTO(user);
}

export async function updateEmailVerifiedAt(
  id: string,
  tx?: PrismaTransaction,
): Promise<UserResponseDTO> {
  const client = tx ?? prisma;
  const user = await client.user.update({
    where: { id },
    data: { emailVerifiedAt: new Date() },
  });

  return toUserResponseDTO(user);
}

export async function updatePasswordAndVerifyEmail(
  id: string,
  passwordHash: string,
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;
  const user = await client.user.findUnique({
    where: { id },
    select: { emailVerifiedAt: true },
  });

  await client.user.update({
    where: { id },
    data: {
      passwordHash,
      emailVerifiedAt: user?.emailVerifiedAt ?? new Date(),
    },
  });
}

export async function suspendUser(
  id: string,
  reason: string,
  tx?: PrismaTransaction,
  suspendedAt: Date = new Date(),
): Promise<UserResponseDTO> {
  const client = tx ?? prisma;
  const user = await client.user.update({
    where: { id },
    data: { suspendedAt, suspensionReason: reason },
  });

  return toUserResponseDTO(user);
}

export async function reinstateUser(
  id: string,
  tx?: PrismaTransaction,
): Promise<UserResponseDTO> {
  const client = tx ?? prisma;
  const user = await client.user.update({
    where: { id },
    data: { suspendedAt: null, suspensionReason: null },
  });

  return toUserResponseDTO(user);
}

export async function setLastLogin(
  id: string,
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;
  await client.user.update({
    where: { id },
    data: { lastLoginAt: new Date() },
  });
}

export type UserRecord = User;
