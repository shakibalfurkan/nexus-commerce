import type {
  DeletedBy,
  UserRoles,
} from "../../generated/prisma/enums.js";
import type { User } from "../../generated/prisma/client.js";
import type { ShippingAddress } from "../../generated/prisma/client.js";
import {
  toAddressSnapshotDTO,
  type AddressSnapshotDTO,
} from "../addresses/address.dto.js";

/** Shape returned by every Prisma read once `passwordHash` is omitted. */
export type UserRow = Omit<User, "passwordHash">;

export interface UserResponseDTO {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  role: UserRoles[];
  emailVerifiedAt: string | null;
  termsAcceptedAt: string;
  marketingConsentAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  lastLoginAt: string | null;
  deletedAt: string | null;
  deletedBy: DeletedBy | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUserRecordInput {
  id: string;
  email: string;
  password: string;
  name: string;
  role: UserRoles[];
  termsAcceptedAt: Date;
  emailVerifiedAt?: Date | null;
  marketingConsentAt?: Date | null;
  avatar?: string | null;
}

export interface AccountStatusDTO {
  userId: string;
  emailVerifiedAt: string | null;
  suspendedAt: string | null;
  deletedAt: string | null;
  /** Default shipping address snapshot for order-service checkout. */
  shippingAddress: AddressSnapshotDTO | null;
}

export function toAccountStatusDTO(
  user: UserRow,
  shippingAddress: ShippingAddress | null = null,
): AccountStatusDTO {
  return {
    userId: user.id,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    suspendedAt: user.suspendedAt?.toISOString() ?? null,
    deletedAt: user.deletedAt?.toISOString() ?? null,
    shippingAddress: shippingAddress
      ? toAddressSnapshotDTO(shippingAddress)
      : null,
  };
}

export function toUserResponseDTO(user: UserRow): UserResponseDTO {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatar: user.avatar ?? null,
    role: user.role,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    termsAcceptedAt: user.termsAcceptedAt.toISOString(),
    marketingConsentAt: user.marketingConsentAt?.toISOString() ?? null,
    suspendedAt: user.suspendedAt?.toISOString() ?? null,
    suspensionReason: user.suspensionReason ?? null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    deletedAt: user.deletedAt?.toISOString() ?? null,
    deletedBy: user.deletedBy ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
