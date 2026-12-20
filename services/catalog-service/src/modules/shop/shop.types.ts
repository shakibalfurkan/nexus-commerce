import type { ShopDocument } from "./shop.model.js";

export const SHOP_STATUSES = [
  "PENDING",
  "ACTIVE",
  "REJECTED",
  "SUSPENDED",
] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];

export interface ShopSettings {
  supportEmail?: string;
  returnPolicy?: string;
  shippingPolicy?: string;
}

export interface ShopDTO {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description: string | null;
  logo: string | null;
  banner: string | null;
  status: ShopStatus;
  statusReason: string | null;
  statusReviewedBy: string | null;
  statusReviewedAt: string | null;
  accountHidden: boolean;
  settings: ShopSettings;
  ratingAvg: number;
  ratingCount: number;
  createdAt: string;
  updatedAt: string;
}

export function toShopDTO(shop: ShopDocument): ShopDTO {
  return {
    id: String(shop._id),
    ownerId: shop.ownerId,
    name: shop.name,
    slug: shop.slug,
    description: shop.description ?? null,
    logo: shop.logoUrl ?? null,
    banner: shop.bannerUrl ?? null,
    status: shop.status,
    statusReason: shop.statusReason ?? null,
    statusReviewedBy: shop.statusReviewedBy ?? null,
    statusReviewedAt: shop.statusReviewedAt?.toISOString() ?? null,
    accountHidden: shop.accountHidden === true,
    settings: {
      ...(shop.settings?.supportEmail ? { supportEmail: shop.settings.supportEmail } : {}),
      ...(shop.settings?.returnPolicy ? { returnPolicy: shop.settings.returnPolicy } : {}),
      ...(shop.settings?.shippingPolicy ? { shippingPolicy: shop.settings.shippingPolicy } : {}),
    },
    ratingAvg: shop.ratingAvg,
    ratingCount: shop.ratingCount,
    createdAt: shop.createdAt.toISOString(),
    updatedAt: shop.updatedAt.toISOString(),
  };
}

export interface CreateShopInput {
  name: string;
  slug?: string;
  description?: string;
  logo?: string;
  banner?: string;
  settings?: ShopSettings;
}

export interface UpdateShopInput {
  name?: string;
  description?: string;
  logo?: string;
  banner?: string;
}
