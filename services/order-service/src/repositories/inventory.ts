import { Prisma, type InventoryItem } from "../generated/prisma/client.js";
import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";
import { decodeCursor, encodeCursor } from "../pagination/cursorPagination.js";
import type { CursorPaginationResult } from "../types/database.types.js";

export interface InventoryLockRow {
  productId: string;
  sellerId: string;
  stockOnHand: number;
  version: number;
}

/**
 * Lock every referenced inventory row in ascending productId order inside the
 * caller's transaction. Sorted `FOR UPDATE` prevents lock-order deadlocks
 * between concurrent checkouts that share products.
 */
export async function lockByProductIds(
  tx: PrismaTransactionClient,
  productIds: string[],
): Promise<InventoryLockRow[]> {
  const uniqueSorted = [...new Set(productIds)].sort();
  if (uniqueSorted.length === 0) return [];

  const rows = await tx.$queryRaw<
    InventoryLockRow[]
  >`SELECT "productId", "sellerId", "stockOnHand", "version"
    FROM "inventory_items"
    WHERE "productId" IN (${Prisma.join(uniqueSorted)})
    ORDER BY "productId"
    FOR UPDATE`;
  return rows;
}

/**
 * Ensure a row exists for the seller's product and lock it. `ON CONFLICT DO
 * NOTHING` followed by `SELECT ... FOR UPDATE` avoids upsert races when a
 * product's inventory is initialized concurrently.
 */
export async function ensureAndLock(
  tx: PrismaTransactionClient,
  productId: string,
  sellerId: string,
): Promise<InventoryLockRow> {
  const now = new Date();
  await tx.$executeRaw`INSERT INTO "inventory_items"
    ("productId", "sellerId", "stockOnHand", "version", "createdAt", "updatedAt")
    VALUES (${productId}, ${sellerId}, 0, 0, ${now}, ${now})
    ON CONFLICT ("productId") DO NOTHING`;

  const rows = await tx.$queryRaw<
    InventoryLockRow[]
  >`SELECT "productId", "sellerId", "stockOnHand", "version"
    FROM "inventory_items"
    WHERE "productId" = ${productId}
    FOR UPDATE`;

  const row = rows[0];
  if (!row) {
    throw new Error("Inventory row was not created or found");
  }
  return row;
}

export async function findByProductIds(
  productIds: string[],
  tx?: PrismaTransactionClient,
): Promise<InventoryItem[]> {
  const unique = [...new Set(productIds)];
  if (unique.length === 0) return [];
  const db = tx ?? prisma;
  return db.inventoryItem.findMany({
    where: { productId: { in: unique } },
  });
}

export async function findByProductId(
  productId: string,
  tx?: PrismaTransactionClient,
): Promise<InventoryItem | null> {
  const db = tx ?? prisma;
  return db.inventoryItem.findUnique({ where: { productId } });
}

export async function listBySeller(params: {
  sellerId: string;
  cursor?: string;
  limit: number;
}): Promise<CursorPaginationResult<InventoryItem>> {
  const where: Prisma.InventoryItemWhereInput = { sellerId: params.sellerId };
  if (params.cursor) {
    const decoded = decodeCursor(params.cursor);
    const createdAt = new Date(decoded.v);
    where.OR = [
      { createdAt: { lt: createdAt } },
      { createdAt, productId: { lt: decoded.id } },
    ];
  }

  const rows = await prisma.inventoryItem.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { productId: "desc" }],
    take: params.limit + 1,
  });
  const hasMore = rows.length > params.limit;
  const data = hasMore ? rows.slice(0, params.limit) : rows;
  const last = data[data.length - 1];
  return {
    data,
    hasMore,
    nextCursor: last
      ? encodeCursor(last.createdAt.toISOString(), last.productId)
      : null,
  };
}

export async function updateStock(
  tx: PrismaTransactionClient,
  productId: string,
  stockOnHand: number,
): Promise<InventoryItem> {
  return tx.inventoryItem.update({
    where: { productId },
    data: { stockOnHand, version: { increment: 1 } },
  });
}

/** Decrement only if enough on-hand stock exists; returns affected row count. */
export async function decrementStock(
  tx: PrismaTransactionClient,
  productId: string,
  quantity: number,
): Promise<number> {
  const result = await tx.inventoryItem.updateMany({
    where: { productId, stockOnHand: { gte: quantity } },
    data: { stockOnHand: { decrement: quantity }, version: { increment: 1 } },
  });
  return result.count;
}

/** Restock returned/refunded units; returns affected row count. */
export async function incrementStock(
  tx: PrismaTransactionClient,
  productId: string,
  quantity: number,
): Promise<number> {
  const result = await tx.inventoryItem.updateMany({
    where: { productId },
    data: { stockOnHand: { increment: quantity }, version: { increment: 1 } },
  });
  return result.count;
}
