import { prisma } from "../lib/prisma.js";
import type { PrismaTransaction } from "../types/database.types.js";
import {
  toUserResponseDTO,
  type CreateUserRecordInput,
  type UserResponseDTO,
  type UserWithProfiles,
} from "../modules/users/user.dto.js";
import { UserRoles } from "../generated/prisma/enums.js";
import type { User } from "../generated/prisma/client.js";

type UserWithIncludes = User & UserWithProfiles;

const userProfileIncludes = {
  customerProfile: {
    include: {
      shippingAddresses: true,
    },
  },
} as const;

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
      passwordHash: data.password as string,
      role: [data.role],
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone ?? null,
      avatar: data.avatar ?? null,
    },
    include: userProfileIncludes,
  });

  return toUserResponseDTO(user as UserWithIncludes);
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
  const user = await prisma.user.findUnique({
    where: { id },
    include: userProfileIncludes,
  });
  return user ? toUserResponseDTO(user as UserWithIncludes) : null;
}

export async function findUserById(
  id: string,
): Promise<UserResponseDTO | null> {
  const user = await prisma.user.findUnique({
    where: {
      id,
      ...activeUserFilter,
    },
    include: userProfileIncludes,
  });

  return user ? toUserResponseDTO(user as UserWithIncludes) : null;
}

export async function findUserByEmail(
  email: string,
): Promise<UserResponseDTO | null> {
  const user = await prisma.user.findUnique({
    where: {
      email,
      ...activeUserFilter,
    },
    include: userProfileIncludes,
  });

  return user ? toUserResponseDTO(user as UserWithIncludes) : null;
}

export async function findUserByEmailIncludingDeleted(
  email: string,
): Promise<UserResponseDTO | null> {
  const user = await prisma.user.findUnique({
    where: { email },
    include: userProfileIncludes,
  });

  return user ? toUserResponseDTO(user as UserWithIncludes) : null;
}

export async function existsByEmailIncludingDeleted(
  email: string,
): Promise<boolean> {
  const count = await prisma.user.count({
    where: { email },
  });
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
    data: {
      deletedAt: new Date(),
      deletedBy,
    },
  });
}

export async function hardDeleteUser(
  id: string,
  tx?: PrismaTransaction,
): Promise<void> {
  const client = tx ?? prisma;
  await client.user.delete({ where: { id } });
}

export async function restoreUser(id: string): Promise<UserResponseDTO> {
  const user = await prisma.user.update({
    where: { id },
    data: {
      deletedAt: null,
      deletedBy: null,
    },
    include: userProfileIncludes,
  });

  return toUserResponseDTO(user as UserWithIncludes);
}

export async function createCustomerProfile(
  userId: string,
  dateOfBirth?: string | undefined,
  marketingOptIn?: boolean | undefined,
  termsAcceptedAt?: Date | undefined,
  marketingOptInAt?: Date | undefined,
  tx?: PrismaTransaction,
) {
  const client = tx ?? prisma;

  const data: {
    userId: string;
    dateOfBirth: Date | null;
    marketingOptIn: boolean;
    termsAcceptedAt?: Date | null;
    marketingOptInAt?: Date | null;
  } = {
    userId,
    dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
    marketingOptIn: marketingOptIn ?? false,
  };
  if (termsAcceptedAt !== undefined) {
    data.termsAcceptedAt = termsAcceptedAt;
  }
  if (marketingOptInAt !== undefined) {
    data.marketingOptInAt = marketingOptInAt;
  }

  return client.customerProfile.create({ data });
}
