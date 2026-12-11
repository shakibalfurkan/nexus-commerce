import type { UserRoles } from "../../generated/prisma/enums.js";
import { isAdminRole } from "./userRoles.js";
import type {
  CustomerProfile,
  ShippingAddress,
  User,
} from "../../generated/prisma/client.js";

export interface ShippingAddressDTO {
  id: string;
  recipientName: string;
  street: string;
  apartment: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
  label: string | null;
}

export interface CustomerProfileDTO {
  firstName: string;
  lastName: string;
  phone: string | null;
  avatar: string | null;
  dateOfBirth: string | null;
  termsAcceptedAt: string | null;
  marketingOptIn: boolean;
  marketingOptInAt: string | null;
  shippingAddresses: ShippingAddressDTO[];
}

export interface AdminProfileDTO {
  firstName: string;
  lastName: string;
  phone: string | null;
  avatar: string | null;
}

export interface UserResponseDTO {
  id: string;
  email: string;
  role: UserRoles[];
  isActive: boolean;
  isBlocked: boolean;
  isDeleted: boolean;
  deletedAt: string | null;
  blockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  profile: CustomerProfileDTO | AdminProfileDTO | null;
}

export interface CreateUserRecordInput {
  id: string;
  email: string;
  password: string;
  role: UserRoles;
  firstName: string;
  lastName: string;
  phone?: string;
  avatar?: string;
}

export type UserWithProfiles = User & {
  customerProfile?:
    | (CustomerProfile & { shippingAddresses: ShippingAddress[] })
    | null;
};

function mapShippingAddress(address: ShippingAddress): ShippingAddressDTO {
  return {
    id: address.id,
    recipientName: address.recipientName,
    street: address.street,
    apartment: address.apartment ?? null,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
    isDefault: address.isDefault,
    label: address.label ?? null,
  };
}

function mapCustomerProfile(
  profile: CustomerProfile & { shippingAddresses: ShippingAddress[] },
  user: User,
): CustomerProfileDTO {
  return {
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone ?? null,
    avatar: user.avatar ?? null,
    dateOfBirth: profile.dateOfBirth?.toISOString() ?? null,
    termsAcceptedAt: profile.termsAcceptedAt?.toISOString() ?? null,
    marketingOptIn: profile.marketingOptIn,
    marketingOptInAt: profile.marketingOptInAt?.toISOString() ?? null,
    shippingAddresses: profile.shippingAddresses.map(mapShippingAddress),
  };
}

function mapAdminProfile(user: User): AdminProfileDTO {
  return {
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone ?? null,
    avatar: user.avatar ?? null,
  };
}

export function toUserResponseDTO(user: UserWithProfiles): UserResponseDTO {
  let profile: CustomerProfileDTO | AdminProfileDTO | null = null;

  if (user.customerProfile) {
    profile = mapCustomerProfile(user.customerProfile, user);
  } else if (user.role.some(isAdminRole)) {
    profile = mapAdminProfile(user);
  }

  const isDeleted = user.deletedAt !== null;

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    isActive: !isDeleted,
    isBlocked: false,
    isDeleted,
    deletedAt: user.deletedAt?.toISOString() ?? null,
    blockedUntil: null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    profile,
  };
}
