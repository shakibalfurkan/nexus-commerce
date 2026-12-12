import type { ProductDocument } from "./product.model.js";

export const PRODUCT_STATUSES = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export type ProductSort = "newest" | "price_asc" | "price_desc" | "rating_desc" | "relevance";

export interface ProductImageRef {
  url: string;
  publicId: string | null;
}

export interface ProductAttribute {
  name: string;
  value: string;
}

export interface ShopSummaryDTO {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  ratingAvg: number;
  ratingCount: number;
}

export interface ProductDTO {
  id: string;
  shopId: string;
  sellerId: string;
  categoryId: string;
  title: string;
  slug: string;
  description: string;
  priceAmountMinor: number;
  priceCurrency: string;
  images: string[];
  attributes: ProductAttribute[];
  status: ProductStatus;
  ratingAvg: number;
  ratingCount: number;
  shop?: ShopSummaryDTO;
  createdAt: string;
  updatedAt: string;
}

export interface ProductLike {
  _id: unknown;
  shopId: unknown;
  sellerId: string;
  categoryId: unknown;
  title: string;
  slug: string;
  description: string;
  priceAmountMinor: number;
  priceCurrency: string;
  images: ProductImageRef[];
  attributes: ProductAttribute[];
  status: ProductStatus;
  ratingAvg: number;
  ratingCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export function toProductDTO(
  product: ProductLike,
  shopSummary?: ShopSummaryDTO,
): ProductDTO {
  return {
    id: String(product._id),
    shopId: String(product.shopId),
    sellerId: product.sellerId,
    categoryId: String(product.categoryId),
    title: product.title,
    slug: product.slug,
    description: product.description,
    priceAmountMinor: product.priceAmountMinor,
    priceCurrency: product.priceCurrency,
    images: product.images.map((img) => img.url),
    attributes: product.attributes.map((a) => ({ name: a.name, value: a.value })),
    status: product.status,
    ratingAvg: product.ratingAvg,
    ratingCount: product.ratingCount,
    ...(shopSummary ? { shop: shopSummary } : {}),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

export function toProductDTOFromDoc(
  product: ProductDocument,
  shopSummary?: ShopSummaryDTO,
): ProductDTO {
  return toProductDTO(product as unknown as ProductLike, shopSummary);
}

export interface CreateProductInput {
  title: string;
  slug?: string;
  description?: string;
  priceAmountMinor: number;
  priceCurrency: string;
  images?: string[];
  attributes?: ProductAttribute[];
  categoryId: string;
  status?: ProductStatus;
}

export interface UpdateProductInput {
  title?: string;
  description?: string;
  priceAmountMinor?: number;
  priceCurrency?: string;
  images?: string[];
  attributes?: ProductAttribute[];
  categoryId?: string;
  status?: ProductStatus;
}
