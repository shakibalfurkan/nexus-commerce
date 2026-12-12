import type { ClientSession } from "mongoose";
import { CatalogDomainEventTypes, SellerDomainEventTypes, type TSellerDomainEvent } from "@nexus/event-contracts";
import * as ShopRepository from "../../repositories/shop.js";
import { writeCatalogOutboxEvent } from "../mongoOutboxAdapter.js";
import logger from "../../utils/logger.js";

/**
 * Dormant handler (decision D5): identity-service emits no seller lifecycle
 * events today, so this consumes the contract in
 * packages/event-contracts/src/events/sellerEvents.ts ahead of its producer.
 * Version-guarded: stale deliveries (version <= last applied) are ignored.
 */
export async function applySellerLifecycleEvent(
  session: ClientSession,
  event: TSellerDomainEvent,
): Promise<void> {
  const shop = await ShopRepository.findByOwnerId(event.payload.sellerId, session);
  if (!shop) {
    logger.info("Seller lifecycle event for unknown shop — ignored", {
      sellerId: event.payload.sellerId,
      eventType: event.eventType,
    });
    return;
  }
  if (event.payload.version <= shop.sellerLifecycleVersion) {
    logger.info("Stale seller lifecycle event ignored", {
      shopId: String(shop._id),
      eventType: event.eventType,
      version: event.payload.version,
    });
    return;
  }

  const status =
    event.eventType === SellerDomainEventTypes.SELLER_SUSPENDED ? "SUSPENDED" : "ACTIVE";

  const updated = await ShopRepository.updateShop(
    shop._id,
    { status, sellerLifecycleVersion: event.payload.version },
    session,
  );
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
}
