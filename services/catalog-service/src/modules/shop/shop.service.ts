import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from "@nexus/errors";
import { cleanupTempFiles } from "../../middlewares/uploadImages.js";
import {
  imageProvider,
  isImageStorageConfigured,
} from "../../providers/cloudinaryImageProvider.js";
import { CatalogDomainEventTypes } from "@nexus/event-contracts";
import * as ShopRepository from "../../repositories/shop.js";
import { writeCatalogOutboxEvent } from "../../events/mongoOutboxAdapter.js";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { withMongoTransaction } from "../../lib/mongoose.js";
import { IdentityClient } from "../../lib/identityClient.js";
import logger from "../../utils/logger.js";
import { isReservedSlug, slugCandidate, slugify } from "../../utils/slug.js";
import type { ShopDocument } from "./shop.model.js";
import {
  toShopDTO,
  type CreateShopInput,
  type ShopDTO,
  type ShopSettings,
  type ShopStatus,
  type UpdateShopInput,
} from "./shop.types.js";

function shopEventPayload(shop: ShopDocument, eventType: string) {
  return {
    eventType,
    aggregateId: String(shop._id),
    payload: {
      shopId: String(shop._id),
      ownerId: shop.ownerId,
      name: shop.name,
      slug: shop.slug,
      status: shop.status,
      ratingAvg: shop.ratingAvg,
      ratingCount: shop.ratingCount,
      version: shop.version,
    },
  };
}

async function resolveCreateSlug(input: CreateShopInput): Promise<{ slug: string; supplied: boolean }> {
  if (input.slug) {
    if (isReservedSlug(input.slug)) {
      throw new BadRequestError("Slug is reserved", "slug");
    }
    if (await ShopRepository.existsBySlug(input.slug)) {
      throw new ConflictError("Shop slug already exists", "slug");
    }
    return { slug: input.slug, supplied: true };
  }
  const base = slugify(input.name);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const candidate = slugCandidate(base, attempt);
    if (isReservedSlug(candidate)) continue;
    if (!(await ShopRepository.existsBySlug(candidate))) {
      return { slug: candidate, supplied: false };
    }
  }
  throw new ConflictError("Could not generate a unique shop slug", "slug");
}

/**
 * Fresh account-state gate before a seller can open a shop. The identity
 * check is a signed internal call (never a JWT claim) and fails closed: an
 * identity outage rejects shop creation with 503 rather than assuming the
 * account is verified. The account's default shipping address comes back in
 * the same response for order-service checkout.
 */
async function assertAccountCanCreateShop(ownerId: string): Promise<void> {
  const status = await IdentityClient.getAccountStatus(ownerId);

  if (!status.emailVerifiedAt) {
    throw new ForbiddenError(
      "Verify your email address before creating a shop",
      "EMAIL_NOT_VERIFIED",
    );
  }
  if (status.deletedAt) {
    throw new ForbiddenError("Account has been deleted", "ACCOUNT_DELETED");
  }
  if (status.suspendedAt) {
    throw new ForbiddenError("Account is suspended", "ACCOUNT_SUSPENDED");
  }
}

async function createShop(ownerId: string, input: CreateShopInput): Promise<ShopDTO> {
  await assertAccountCanCreateShop(ownerId);

  if (await ShopRepository.existsByOwnerId(ownerId)) {
    throw new ConflictError("Seller already has a shop", "ownerId");
  }
  const { slug } = await resolveCreateSlug(input);

  const shop = await withMongoTransaction(async (session) => {
    const created = await ShopRepository.createShop(
      {
        ownerId,
        name: input.name,
        slug,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.logo !== undefined ? { logoUrl: input.logo } : {}),
        ...(input.banner !== undefined ? { bannerUrl: input.banner } : {}),
        ...(input.settings !== undefined ? { settings: input.settings } : {}),
      },
      session,
    );
    const ev = shopEventPayload(created, CatalogDomainEventTypes.SHOP_CREATED);
    await writeCatalogOutboxEvent(session, {
      eventType: ev.eventType,
      aggregateId: ev.aggregateId,
      payload: ev.payload,
    });
    return created;
  });
  triggerOutbox();
  return toShopDTO(shop);
}

async function requireOwnShop(ownerId: string): Promise<ShopDocument> {
  const shop = await ShopRepository.findByOwnerId(ownerId);
  if (!shop) throw new NotFoundError("Shop not found", "shop");
  return shop;
}

async function getOwnShop(ownerId: string): Promise<ShopDTO> {
  return toShopDTO(await requireOwnShop(ownerId));
}

async function getPublicShop(slug: string): Promise<ShopDTO> {
  const shop = await ShopRepository.findBySlug(slug);
  if (!shop || shop.status !== "ACTIVE" || shop.accountHidden) {
    throw new NotFoundError("Shop not found", "slug");
  }
  return toShopDTO(shop);
}

async function listPublicShops(params: {
  cursor?: string;
  limit: number;
  q?: string;
}): Promise<{ data: ShopDTO[]; nextCursor: string | null; hasMore: boolean }> {
  const result = await ShopRepository.listPublic(params);
  return { data: result.data.map(toShopDTO), nextCursor: result.nextCursor, hasMore: result.hasMore };
}

async function updateOwnShop(ownerId: string, input: UpdateShopInput): Promise<ShopDTO> {
  const shop = await requireOwnShop(ownerId);
  const set: Record<string, unknown> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.description !== undefined) set.description = input.description;
  if (input.logo !== undefined) set.logoUrl = input.logo;
  if (input.banner !== undefined) set.bannerUrl = input.banner;

  const updated = await withMongoTransaction(async (session) => {
    const next = await ShopRepository.updateShop(shop._id, set, session);
    if (!next) throw new NotFoundError("Shop not found", "shop");
    const ev = shopEventPayload(next, CatalogDomainEventTypes.SHOP_UPDATED);
    await writeCatalogOutboxEvent(session, {
      eventType: ev.eventType,
      aggregateId: ev.aggregateId,
      payload: ev.payload,
    });
    return next;
  });
  triggerOutbox();
  return toShopDTO(updated);
}

async function updateOwnSettings(ownerId: string, settings: Partial<ShopSettings>): Promise<ShopDTO> {
  const shop = await requireOwnShop(ownerId);
  const set: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (value !== undefined) set[`settings.${key}`] = value;
  }
  if (Object.keys(set).length === 0) {
    throw new BadRequestError("At least one setting is required", "settings");
  }
  const updated = await withMongoTransaction(async (session) => {
    const next = await ShopRepository.updateShop(shop._id, set, session);
    if (!next) throw new NotFoundError("Shop not found", "shop");
    const ev = shopEventPayload(next, CatalogDomainEventTypes.SHOP_UPDATED);
    await writeCatalogOutboxEvent(session, {
      eventType: ev.eventType,
      aggregateId: ev.aggregateId,
      payload: ev.payload,
    });
    return next;
  });
  triggerOutbox();
  return toShopDTO(updated);
}

async function adminListShops(params: {
  cursor?: string;
  limit: number;
  status?: ShopStatus;
}): Promise<{ data: ShopDTO[]; nextCursor: string | null; hasMore: boolean }> {
  const result = await ShopRepository.listAdmin(params);
  return { data: result.data.map(toShopDTO), nextCursor: result.nextCursor, hasMore: result.hasMore };
}

async function adminSetShopStatus(
  shopId: string,
  input: { status: "ACTIVE" | "REJECTED" | "SUSPENDED"; reason?: string },
  actorId: string,
): Promise<ShopDTO> {
  const shop = await ShopRepository.findById(shopId);
  if (!shop) throw new NotFoundError("Shop not found", "id");

  const reason = input.reason?.trim() ?? "";
  if ((input.status === "REJECTED" || input.status === "SUSPENDED") && !reason) {
    throw new BadRequestError(
      `A reason is required to mark a shop ${input.status}`,
      "reason",
    );
  }

  if (
    shop.status === input.status &&
    (shop.statusReason ?? null) ===
      (input.status === "ACTIVE" ? null : reason || null)
  ) {
    return toShopDTO(shop);
  }

  const reviewedAt = new Date();
  const set: Record<string, unknown> = {
    status: input.status,
    statusReason: input.status === "ACTIVE" ? null : reason,
    statusReviewedBy: actorId,
    statusReviewedAt: reviewedAt,
  };

  const updated = await withMongoTransaction(async (session) => {
    const next = await ShopRepository.updateShop(shop._id, set, session);
    if (!next) throw new NotFoundError("Shop not found", "id");
    const ev = shopEventPayload(next, CatalogDomainEventTypes.SHOP_UPDATED);
    await writeCatalogOutboxEvent(session, {
      eventType: ev.eventType,
      aggregateId: ev.aggregateId,
      payload: ev.payload,
    });
    return next;
  });
  triggerOutbox();
  logger.info("Admin changed shop status", {
    actorId,
    shopId,
    status: input.status,
  });
  return toShopDTO(updated);
}

// ─── Image upload (multer temp → Cloudinary → attach → temp cleanup) ───

async function uploadShopImage(
  ownerId: string,
  kind: "logo" | "banner",
  file: Express.Multer.File,
): Promise<ShopDTO> {
  try {
    const shop = await requireOwnShop(ownerId);
    if (!isImageStorageConfigured) {
      throw new ServiceUnavailableError("Image storage is not configured");
    }
    const uploaded = await imageProvider.upload(
      file.path,
      `nexus-catalog/shops/${String(shop._id)}`,
    );
    const urlField = kind === "logo" ? "logoUrl" : "bannerUrl";
    const publicIdField = kind === "logo" ? "logoPublicId" : "bannerPublicId";
    const previousPublicId = kind === "logo" ? shop.logoPublicId : shop.bannerPublicId;
    let updated: ShopDocument;
    try {
      updated = await withMongoTransaction(async (session) => {
        const next = await ShopRepository.updateShop(
          shop._id,
          { [urlField]: uploaded.url, [publicIdField]: uploaded.publicId },
          session,
        );
        if (!next) throw new NotFoundError("Shop not found", "shop");
        const ev = shopEventPayload(next, CatalogDomainEventTypes.SHOP_UPDATED);
        await writeCatalogOutboxEvent(session, {
          eventType: ev.eventType,
          aggregateId: ev.aggregateId,
          payload: ev.payload,
        });
        return next;
      });
    } catch (error) {
      await imageProvider.destroy(uploaded.publicId);
      throw error;
    }
    triggerOutbox();
    if (previousPublicId && previousPublicId !== uploaded.publicId) {
      void imageProvider.destroy(previousPublicId);
    }
    return toShopDTO(updated);
  } finally {
    cleanupTempFiles([file]);
  }
}

export const ShopService = {
  createShop,
  getOwnShop,
  getPublicShop,
  listPublicShops,
  updateOwnShop,
  updateOwnSettings,
  adminListShops,
  adminSetShopStatus,
  requireOwnShop,
  uploadShopImage,
};
