import type { ClientSession } from "mongoose";
import {
  CatalogDomainEventTypes,
  type UserDeletedEvent,
  type UserReinstatedEvent,
  type UserRestoredEvent,
  type UserSuspendedEvent,
} from "@nexus/event-contracts";
import * as ShopRepository from "../../repositories/shop.js";
import { writeCatalogOutboxEvent } from "../mongoOutboxAdapter.js";
import logger from "../../utils/logger.js";

/**
 * Identity account-state events toggle a separate `accountHidden` flag on the
 * owner's shop. They never overwrite `status` (admin moderation owns that), so
 * reinstating/restoring the account reveals the shop again exactly as the
 * moderator left it. Product visibility is derived from the shop join, so the
 * same flag hides the owner's products without per-product writes. Dedup is
 * handled by the consumer's processed-events claim.
 */
async function setShopAccountHidden(
  session: ClientSession,
  userId: string,
  accountHidden: boolean,
  eventType: string,
): Promise<void> {
  const shop = await ShopRepository.findByOwnerId(userId, session);
  if (!shop) {
    logger.info("Account lifecycle event for unknown shop — ignored", {
      userId,
      eventType,
    });
    return;
  }
  if (shop.accountHidden === accountHidden) return;

  const updated = await ShopRepository.updateShop(
    shop._id,
    { accountHidden },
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
  logger.info("Applied account lifecycle event to shop", {
    userId,
    eventType,
    shopId: String(updated._id),
    accountHidden,
    status: updated.status,
  });
}

export async function applyUserSuspended(
  session: ClientSession,
  event: UserSuspendedEvent,
): Promise<void> {
  await setShopAccountHidden(session, event.payload.userId, true, event.eventType);
}

export async function applyUserReinstated(
  session: ClientSession,
  event: UserReinstatedEvent,
): Promise<void> {
  await setShopAccountHidden(session, event.payload.userId, false, event.eventType);
}

export async function applyUserDeleted(
  session: ClientSession,
  event: UserDeletedEvent,
): Promise<void> {
  await setShopAccountHidden(session, event.payload.userId, true, event.eventType);
}

export async function applyUserRestored(
  session: ClientSession,
  event: UserRestoredEvent,
): Promise<void> {
  await setShopAccountHidden(session, event.payload.userId, false, event.eventType);
}
