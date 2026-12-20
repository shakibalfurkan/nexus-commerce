import type { ShippingAddress } from "../../generated/prisma/client.js";

export interface AddressDTO {
  id: string;
  label: string | null;
  recipientName: string;
  phone: string;
  street: string;
  apartment: string | null;
  city: string;
  state: string | null;
  postalCode: string;
  country: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AddressSnapshotDTO {
  id: string;
  label: string | null;
  recipientName: string;
  phone: string;
  street: string;
  apartment: string | null;
  city: string;
  state: string | null;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface CreateAddressInput {
  label?: string | null | undefined;
  recipientName: string;
  phone: string;
  street: string;
  apartment?: string | null | undefined;
  city: string;
  state?: string | null | undefined;
  postalCode: string;
  country: string;
  isDefault?: boolean | undefined;
}

export interface UpdateAddressInput {
  label?: string | null | undefined;
  recipientName?: string | undefined;
  phone?: string | undefined;
  street?: string | undefined;
  apartment?: string | null | undefined;
  city?: string | undefined;
  state?: string | null | undefined;
  postalCode?: string | undefined;
  country?: string | undefined;
  isDefault?: boolean | undefined;
}

export function toAddressDTO(address: ShippingAddress): AddressDTO {
  return {
    id: address.id,
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    street: address.street,
    apartment: address.apartment,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
    isDefault: address.isDefault,
    createdAt: address.createdAt.toISOString(),
    updatedAt: address.updatedAt.toISOString(),
  };
}

export function toAddressSnapshotDTO(
  address: ShippingAddress,
): AddressSnapshotDTO {
  return {
    id: address.id,
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    street: address.street,
    apartment: address.apartment,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
    isDefault: address.isDefault,
  };
}
