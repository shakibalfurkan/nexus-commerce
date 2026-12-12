import type { ClientSession } from "mongoose";
import { CatalogDomainEventTypes, type UserDeletedEvent, type UserRestoredEvent } from "@nexus/event-contracts";
import * as ShopRepository from "../../repositories/shop.js";
import { writeCatalogOutboxEvent } from "../mongoOutboxAdapter.js";
import logger from "../../utils/logger.js";

/**
 * Active handlers for identity's existing events: a deleted account's shop
 * is suspended (hidden with its products); a restored account's shop goes
 * back to DRAFT so the seller deliberately republishes. Dedup is handled by
 * the consumer's processed-events claim (these events carry no version).
 */
async function setShopStatusFromUserEvent(
  session: ClientSession,
  userId: string,
  apply: (current: string) => string | null,
  eventType: string,
): Promise<void> {
  const shop = await ShopRepository.findByOwnerId(userId, session);
  if (!shop) return;
  const nextStatus = apply(shop.status);
  if (!nextStatus || nextStatus === shop.status) return;

  const updated = await ShopRepository.updateShop(shop._id, { status: nextStatus }, session);
  if (!updated) return;

  await writeCatalogOutboxEvent(session, {
    eventType: CatalogDomainEventTypes.SHOP_UPDATED,
    aggregateId: String(updated._id),
    payload: {
      shopId: String(updated._id),
      ownerId: updated.ownerId,
      name: updated.name,
      slug: updated.slug,
      status: updated.status,
      ratingAvg: updated.ratingAvg,
      ratingCount: updated.ratingCount,
      version: updated.version,
    },
  });
  logger.info("Applied user lifecycle event to shop", {
    userId,
    eventType,
    shopId: String(updated._id),
    status: updated.status,
  });
}

export async function applyUserDeleted(
  session: ClientSession,
  event: UserDeletedEvent,
): Promise<void> {
  await setShopStatusFromUserEvent(
    session,
    event.payload.userId,
    (current) => (current === "SUSPENDED" ? null : "SUSPENDED"),
    event.eventType,
  );
}

export async function applyUserRestored(
  session: ClientSession,
  event: UserRestoredEvent,
): Promise<void> {
  await setShopStatusFromUserEvent(
    session,
    event.payload.userId,
    (current) => (current === "SUSPENDED" ? "DRAFT" : null),
    event.eventType,
  );
}
