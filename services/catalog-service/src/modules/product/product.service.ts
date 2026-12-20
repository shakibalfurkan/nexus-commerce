import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from "@nexus/errors";
import { CatalogDomainEventTypes } from "@nexus/event-contracts";
import type { ClientSession } from "mongoose";
import * as ProductRepository from "../../repositories/product.js";
import * as CategoryRepository from "../../repositories/category.js";
import * as ShopRepository from "../../repositories/shop.js";
import { ShopService } from "../shop/shop.service.js";
import { writeCatalogOutboxEvent } from "../../events/mongoOutboxAdapter.js";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { withMongoTransaction } from "../../lib/mongoose.js";
import { cleanupTempFiles } from "../../middlewares/uploadImages.js";
import { imageProvider, isImageStorageConfigured } from "../../providers/cloudinaryImageProvider.js";
import { ImageProviderError } from "../../providers/imageProviderError.js";
import logger from "../../utils/logger.js";
import { isReservedSlug, slugCandidate, slugify } from "../../utils/slug.js";
import type { ProductDocument } from "./product.model.js";
import {
  toProductDTO,
  toProductDTOFromDoc,
  type CreateProductInput,
  type ProductAttribute,
  type ProductDTO,
  type ProductImageRef,
  type ProductSort,
  type UpdateProductInput,
} from "./product.types.js";
import type { PublicListQuery } from "./product.validation.js";

const MAX_IMAGES = 10;

function productEventPayload(product: ProductDocument, eventType: string) {
  return {
    eventType,
    aggregateId: String(product._id),
    payload: {
      productId: String(product._id),
      shopId: String(product.shopId),
      sellerId: product.sellerId,
      categoryId: String(product.categoryId),
      title: product.title,
      slug: product.slug,
      priceAmountMinor: product.priceAmountMinor,
      priceCurrency: product.priceCurrency,
      firstImage: product.images[0]?.url ?? null,
      status: product.status,
      ratingAvg: product.ratingAvg,
      ratingCount: product.ratingCount,
      version: product.version,
    },
  };
}

async function writeProductEvent(
  session: ClientSession,
  product: ProductDocument,
  eventType: string,
): Promise<void> {
  const ev = productEventPayload(product, eventType);
  await writeCatalogOutboxEvent(session, {
    eventType: ev.eventType,
    aggregateId: ev.aggregateId,
    payload: ev.payload,
  });
}

async function resolveCreateSlug(input: CreateProductInput): Promise<string> {
  if (input.slug) {
    if (isReservedSlug(input.slug)) throw new BadRequestError("Slug is reserved", "slug");
    if (await ProductRepository.existsBySlug(input.slug)) {
      throw new ConflictError("Product slug already exists", "slug");
    }
    return input.slug;
  }
  const base = slugify(input.title);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const candidate = slugCandidate(base, attempt);
    if (isReservedSlug(candidate)) continue;
    if (!(await ProductRepository.existsBySlug(candidate))) return candidate;
  }
  throw new ConflictError("Could not generate a unique product slug", "slug");
}

async function assertCategoryExists(categoryId: string): Promise<void> {
  const category = await CategoryRepository.findById(categoryId);
  if (!category) throw new BadRequestError("Category not found", "categoryId");
}

function urlImages(urls: string[]): ProductImageRef[] {
  return urls.map((url) => ({ url, publicId: null }));
}

// ─── Seller writes ───

async function createProduct(sellerId: string, input: CreateProductInput): Promise<ProductDTO> {
  const shop = await ShopService.requireOwnShop(sellerId);
  await assertCategoryExists(input.categoryId);
  const slug = await resolveCreateSlug(input);

  const product = await withMongoTransaction(async (session) => {
    const created = await ProductRepository.createProduct(
      {
        shopId: String(shop._id),
        sellerId,
        categoryId: input.categoryId,
        title: input.title,
        slug,
        description: input.description ?? "",
        priceAmountMinor: input.priceAmountMinor,
        priceCurrency: input.priceCurrency,
        images: urlImages(input.images ?? []),
        attributes: input.attributes ?? ([] as ProductAttribute[]),
        status: input.status ?? "DRAFT",
      },
      session,
    );
    await writeProductEvent(session, created, CatalogDomainEventTypes.PRODUCT_CREATED);
    return created;
  });
  triggerOutbox();
  return toProductDTOFromDoc(product);
}

async function requireOwnProduct(id: string, sellerId: string): Promise<ProductDocument> {
  const product = await ProductRepository.findOwnById(id, sellerId);
  if (!product) throw new NotFoundError("Product not found", "id");
  return product;
}

async function getOwnProduct(id: string, sellerId: string): Promise<ProductDTO> {
  return toProductDTOFromDoc(await requireOwnProduct(id, sellerId));
}

async function updateProduct(
  id: string,
  sellerId: string,
  input: UpdateProductInput,
): Promise<ProductDTO> {
  const existing = await requireOwnProduct(id, sellerId);
  if (existing.status === "ARCHIVED") {
    throw new BadRequestError("Archived products cannot be modified", "status");
  }
  if (input.categoryId) await assertCategoryExists(input.categoryId);

  const set: Record<string, unknown> = {};
  if (input.title !== undefined) set.title = input.title;
  if (input.description !== undefined) set.description = input.description;
  if (input.priceAmountMinor !== undefined) set.priceAmountMinor = input.priceAmountMinor;
  if (input.priceCurrency !== undefined) set.priceCurrency = input.priceCurrency;
  if (input.images !== undefined) set.images = urlImages(input.images);
  if (input.attributes !== undefined) set.attributes = input.attributes;
  if (input.categoryId !== undefined) set.categoryId = input.categoryId;
  if (input.status !== undefined) set.status = input.status;

  const updated = await withMongoTransaction(async (session) => {
    const next = await ProductRepository.updateProduct(existing._id, set, session);
    if (!next) throw new NotFoundError("Product not found", "id");
    const becameArchived = input.status === "ARCHIVED" && existing.status !== "ARCHIVED";
    await writeProductEvent(
      session,
      next,
      becameArchived
        ? CatalogDomainEventTypes.PRODUCT_ARCHIVED
        : CatalogDomainEventTypes.PRODUCT_UPDATED,
    );
    return next;
  });
  triggerOutbox();
  return toProductDTOFromDoc(updated);
}

async function listOwnProducts(
  sellerId: string,
  params: { cursor?: string; limit: number; status?: string; categoryId?: string },
): Promise<{ data: ProductDTO[]; nextCursor: string | null; hasMore: boolean }> {
  const result = await ProductRepository.listOwn({ sellerId, ...params });
  return {
    data: result.data.map((p) => toProductDTOFromDoc(p)),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

// ─── Image upload/remove (multer temp → Cloudinary → DB attach → temp cleanup) ───

function assertImageStorage(): void {
  if (!isImageStorageConfigured) {
    throw new ServiceUnavailableError("Image storage is not configured");
  }
}

async function uploadAndAttach(
  sellerId: string,
  productId: string,
  files: Express.Multer.File[],
): Promise<ProductDTO> {
  const existing = await requireOwnProduct(productId, sellerId);
  if (existing.status === "ARCHIVED") {
    throw new BadRequestError("Archived products cannot be modified", "status");
  }
  if (existing.images.length + files.length > MAX_IMAGES) {
    throw new BadRequestError(`A product can have at most ${MAX_IMAGES} images`, "images");
  }
  assertImageStorage();

  const uploaded: ProductImageRef[] = [];
  try {
    for (const file of files) {
      const result = await imageProvider.upload(
        file.path,
        `nexus-catalog/products/${productId}`,
      );
      uploaded.push({ url: result.url, publicId: result.publicId });
    }
  } catch (error) {
    await Promise.allSettled(
      uploaded.map((img) => (img.publicId ? imageProvider.destroy(img.publicId) : Promise.resolve())),
    );
    if (error instanceof ImageProviderError && !error.retryable) {
      throw new ServiceUnavailableError("Image storage is not configured");
    }
    throw error;
  }

  try {
    const updated = await withMongoTransaction(async (session) => {
      const current = await ProductRepository.findOwnById(productId, sellerId, session);
      if (!current) throw new NotFoundError("Product not found", "id");
      if (current.images.length + uploaded.length > MAX_IMAGES) {
        throw new BadRequestError(`A product can have at most ${MAX_IMAGES} images`, "images");
      }
      const next = await ProductRepository.updateProduct(
        current._id,
        { images: [...current.images, ...uploaded] },
        session,
      );
      if (!next) throw new NotFoundError("Product not found", "id");
      await writeProductEvent(session, next, CatalogDomainEventTypes.PRODUCT_UPDATED);
      return next;
    });
    triggerOutbox();
    return toProductDTOFromDoc(updated);
  } catch (error) {
    // Compensation: the DB did not reference these assets — remove them.
    await Promise.allSettled(
      uploaded.map((img) => (img.publicId ? imageProvider.destroy(img.publicId) : Promise.resolve())),
    );
    throw error;
  } finally {
    cleanupTempFiles(files);
  }
}

async function addProductImages(
  sellerId: string,
  productId: string,
  files: Express.Multer.File[],
): Promise<ProductDTO> {
  try {
    if (files.length === 0) throw new BadRequestError("No image files provided", "images");
    return await uploadAndAttach(sellerId, productId, files);
  } catch (error) {
    cleanupTempFiles(files);
    throw error;
  }
}

async function removeProductImage(
  sellerId: string,
  productId: string,
  url: string,
): Promise<ProductDTO> {
  const existing = await requireOwnProduct(productId, sellerId);
  const removed = existing.images.filter((img) => img.url === url);
  if (removed.length === 0) throw new NotFoundError("Image not found on this product", "url");

  const updated = await withMongoTransaction(async (session) => {
    const current = await ProductRepository.findOwnById(productId, sellerId, session);
    if (!current) throw new NotFoundError("Product not found", "id");
    const next = await ProductRepository.updateProduct(
      current._id,
      { images: current.images.filter((img) => img.url !== url) },
      session,
    );
    if (!next) throw new NotFoundError("Product not found", "id");
    await writeProductEvent(session, next, CatalogDomainEventTypes.PRODUCT_UPDATED);
    return next;
  });
  triggerOutbox();
  for (const img of removed) {
    if (img.publicId) void imageProvider.destroy(img.publicId);
  }
  return toProductDTOFromDoc(updated);
}

// ─── Public reads ───

function parseAttributeFilters(query: PublicListQuery): Array<{ name: string; values: string[] }> {
  if (!query.attr) return [];
  const raw = Array.isArray(query.attr) ? query.attr : [query.attr];
  if (raw.length > 10) throw new BadRequestError("Too many attribute filters", "attr");
  const byName = new Map<string, string[]>();
  for (const pair of raw) {
    const sep = pair.indexOf(":");
    if (sep <= 0 || sep === pair.length - 1) {
      throw new BadRequestError("Attribute filter must be name:value", "attr");
    }
    const name = pair.slice(0, sep).trim();
    const value = pair.slice(sep + 1).trim();
    if (!name || !value || name.length > 50 || value.length > 100) {
      throw new BadRequestError("Attribute filter must be name:value", "attr");
    }
    const list = byName.get(name) ?? [];
    list.push(value);
    byName.set(name, list);
  }
  return [...byName.entries()].map(([name, values]) => ({ name, values }));
}

async function listPublicProducts(
  query: PublicListQuery,
): Promise<{ data: ProductDTO[]; nextCursor: string | null; hasMore: boolean }> {
  if (
    query.priceMinMinor !== undefined &&
    query.priceMaxMinor !== undefined &&
    query.priceMinMinor > query.priceMaxMinor
  ) {
    throw new BadRequestError("priceMinMinor must be <= priceMaxMinor", "priceMinMinor");
  }

  const match: Record<string, unknown> = {};
  if (query.categoryId) match.categoryId = query.categoryId;
  if (query.shopId) match.shopId = query.shopId;
  if (query.priceMinMinor !== undefined) {
    match.priceAmountMinor = { ...(match.priceAmountMinor as object), $gte: query.priceMinMinor };
  }
  if (query.priceMaxMinor !== undefined) {
    match.priceAmountMinor = { ...(match.priceAmountMinor as object), $lte: query.priceMaxMinor };
  }
  const attrFilters = parseAttributeFilters(query);
  if (attrFilters.length > 0) {
    match.$and = attrFilters.map((f) => ({
      attributes: { $elemMatch: { name: f.name, value: { $in: f.values } } },
    }));
  }

  let categoryId = query.categoryId;
  if (query.categorySlug && !categoryId) {
    const category = await CategoryRepository.findBySlug(query.categorySlug);
    if (!category) return { data: [], nextCursor: null, hasMore: false };
    categoryId = String(category._id);
    match.categoryId = categoryId;
  }
  if (query.shopSlug && !query.shopId) {
    const shop = await ShopRepository.findBySlug(query.shopSlug);
    if (!shop) return { data: [], nextCursor: null, hasMore: false };
    match.shopId = String(shop._id);
  }

  const sort: ProductSort = query.sort ?? (query.q ? "relevance" : "newest");
  if (sort === "relevance" && !query.q) {
    throw new BadRequestError("relevance sort requires q", "sort");
  }

  const result = await ProductRepository.listPublic({
    match,
    sort,
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
    ...(query.q ? { q: query.q } : {}),
  });

  return {
    data: result.data.map((row) => toProductDTO(row.product as never, row.shop)),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

async function getPublicProduct(slug: string): Promise<ProductDTO> {
  const row = await ProductRepository.findPublicBySlug(slug);
  if (!row) throw new NotFoundError("Product not found", "slug");
  return toProductDTO(row.product as never, row.shop);
}

// ─── Admin ───

async function listAdminProducts(params: {
  cursor?: string;
  limit: number;
  status?: string;
  shopId?: string;
  sellerId?: string;
  categoryId?: string;
}): Promise<{ data: ProductDTO[]; nextCursor: string | null; hasMore: boolean }> {
  const result = await ProductRepository.listAdmin(params);
  return {
    data: result.data.map((p) => toProductDTOFromDoc(p)),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

async function adminSetProductStatus(
  id: string,
  status: "ACTIVE" | "ARCHIVED",
  actorId: string,
): Promise<ProductDTO> {
  const existing = await ProductRepository.findById(id);
  if (!existing) throw new NotFoundError("Product not found", "id");
  if (existing.status === status) return toProductDTOFromDoc(existing);

  const updated = await withMongoTransaction(async (session) => {
    const next = await ProductRepository.updateProduct(existing._id, { status }, session);
    if (!next) throw new NotFoundError("Product not found", "id");
    await writeProductEvent(
      session,
      next,
      status === "ARCHIVED"
        ? CatalogDomainEventTypes.PRODUCT_ARCHIVED
        : CatalogDomainEventTypes.PRODUCT_UPDATED,
    );
    return next;
  });
  triggerOutbox();
  logger.info("Admin changed product status", { actorId, productId: id, status });
  return toProductDTOFromDoc(updated);
}

// ─── Internal batch (route lands in Phase 5; service consumed there) ───

export interface ProductSnapshot {
  productId: string;
  title: string;
  slug: string;
  priceAmountMinor: number;
  priceCurrency: string;
  firstImage: string | null;
  shopId: string;
  sellerId: string;
  categoryId: string;
  status: string;
  ratingAvg: number;
  ratingCount: number;
  version: number;
  shopStatus: string;
  shopAccountHidden: boolean;
}

async function getProductSnapshots(
  productIds: string[],
): Promise<{ items: ProductSnapshot[]; missingIds: string[] }> {
  const found = await ProductRepository.findByIds(productIds);
  const shopIds = [...new Set(found.map((p) => String(p.shopId)))];
  const shops = await ShopRepository.findByIds(shopIds);
  const shopById = new Map(shops.map((shop) => [String(shop._id), shop]));
  const byId = new Map(found.map((p) => [String(p._id), p]));
  const items: ProductSnapshot[] = [];
  const missingIds: string[] = [];
  for (const id of productIds) {
    const product = byId.get(id);
    if (!product) {
      missingIds.push(id);
      continue;
    }
    const shop = shopById.get(String(product.shopId));
    items.push({
      productId: String(product._id),
      title: product.title,
      slug: product.slug,
      priceAmountMinor: product.priceAmountMinor,
      priceCurrency: product.priceCurrency,
      firstImage: product.images[0]?.url ?? null,
      shopId: String(product.shopId),
      sellerId: product.sellerId,
      categoryId: String(product.categoryId),
      status: product.status,
      ratingAvg: product.ratingAvg,
      ratingCount: product.ratingCount,
      version: product.version,
      shopStatus: shop?.status ?? "MISSING",
      shopAccountHidden: shop ? shop.accountHidden === true : true,
    });
  }
  return { items, missingIds };
}

export const ProductService = {
  createProduct,
  getOwnProduct,
  updateProduct,
  listOwnProducts,
  addProductImages,
  removeProductImage,
  listPublicProducts,
  getPublicProduct,
  listAdminProducts,
  adminSetProductStatus,
  getProductSnapshots,
};
