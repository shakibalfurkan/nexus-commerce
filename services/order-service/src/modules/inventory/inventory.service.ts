import { ConflictError, NotFoundError } from "@nexus/errors";
import type { InventoryItem } from "../../generated/prisma/client.js";
import { CatalogClient } from "../../lib/catalogClient.js";
import { prisma } from "../../lib/prisma.js";
import * as InventoryRepository from "../../repositories/inventory.js";
import * as OrderItemRepository from "../../repositories/orderItem.js";

export interface InventoryDTO {
  productId: string;
  sellerId: string;
  stockOnHand: number;
  reserved: number;
  available: number;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

function toInventoryDTO(item: InventoryItem, reserved: number): InventoryDTO {
  return {
    productId: item.productId,
    sellerId: item.sellerId,
    stockOnHand: item.stockOnHand,
    reserved,
    available: Math.max(0, item.stockOnHand - reserved),
    version: item.version,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

/**
 * Ownership is verified against the fresh catalog snapshot (order-service has
 * no product replica). Missing and foreign products both look like 404 so a
 * seller cannot probe another seller's catalog ids.
 */
async function assertOwnedProduct(
  sellerId: string,
  productId: string,
): Promise<void> {
  const result = await CatalogClient.getProductSnapshots([productId]);
  const product = result.items[0];
  if (!product || product.sellerId !== sellerId) {
    throw new NotFoundError("Product not found", "productId");
  }
}

async function listSellerInventory(
  sellerId: string,
  params: { cursor?: string; limit: number },
): Promise<{
  data: InventoryDTO[];
  nextCursor: string | null;
  hasMore: boolean;
}> {
  const result = await InventoryRepository.listBySeller({
    sellerId,
    limit: params.limit,
    ...(params.cursor !== undefined ? { cursor: params.cursor } : {}),
  });
  const now = new Date();
  const reservations = await OrderItemRepository.sumActiveReservations(
    result.data.map((item) => item.productId),
    now,
  );
  return {
    data: result.data.map((item) =>
      toInventoryDTO(item, reservations.get(item.productId) ?? 0),
    ),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

async function getSellerInventoryItem(
  sellerId: string,
  productId: string,
): Promise<InventoryDTO> {
  await assertOwnedProduct(sellerId, productId);
  const now = new Date();
  const [item, reserved] = await Promise.all([
    InventoryRepository.findByProductId(productId),
    OrderItemRepository.sumActiveReservationsForProduct(productId, now),
  ]);
  if (!item) {
    return {
      productId,
      sellerId,
      stockOnHand: 0,
      reserved,
      available: 0,
      version: 0,
      createdAt: null,
      updatedAt: null,
    };
  }
  return toInventoryDTO(item, reserved);
}

/**
 * Set physical stock-on-hand. `stockOnHand` includes units currently held by
 * unexpired PENDING_PAYMENT reservations, so it can never be lowered below the
 * derived active reservation count (409) — that invariant keeps paid orders
 * fulfillable. The inventory row is locked `FOR UPDATE` during the check.
 */
async function setSellerStock(
  sellerId: string,
  productId: string,
  stockOnHand: number,
): Promise<InventoryDTO> {
  await assertOwnedProduct(sellerId, productId);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const locked = await InventoryRepository.ensureAndLock(
      tx,
      productId,
      sellerId,
    );
    if (locked.sellerId !== sellerId) {
      throw new NotFoundError("Product not found", "productId");
    }
    const reserved = await OrderItemRepository.sumActiveReservationsForProduct(
      productId,
      now,
      tx,
    );
    if (stockOnHand < reserved) {
      throw new ConflictError(
        `stockOnHand cannot be lower than ${reserved} active reservations`,
        "STOCK_BELOW_RESERVED",
      );
    }
    const updated = await InventoryRepository.updateStock(
      tx,
      productId,
      stockOnHand,
    );
    return toInventoryDTO(updated, reserved);
  });
}

export const InventoryService = {
  listSellerInventory,
  getSellerInventoryItem,
  setSellerStock,
};
