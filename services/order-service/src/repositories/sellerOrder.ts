import type { Prisma } from "../generated/prisma/client.js";
import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";
import { decodeCursor, encodeCursor } from "../pagination/cursorPagination.js";
import type { CursorPaginationResult } from "../types/database.types.js";

export const sellerOrderInclude = {
  items: { orderBy: { createdAt: "asc" as const } },
  order: {
    select: {
      id: true,
      orderNumber: true,
      userId: true,
      status: true,
      currency: true,
      shippingAddress: true,
      expiresAt: true,
      paidAt: true,
      cancelledAt: true,
      refundedAt: true,
      completedAt: true,
      cancelReason: true,
      createdAt: true,
    },
  },
} satisfies Prisma.SellerOrderInclude;

export const sellerOrderListInclude = {
  items: { orderBy: { createdAt: "asc" as const } },
  order: {
    select: {
      id: true,
      orderNumber: true,
      userId: true,
      status: true,
      currency: true,
      shippingAddress: true,
      expiresAt: true,
      paidAt: true,
      cancelledAt: true,
      refundedAt: true,
      completedAt: true,
      cancelReason: true,
      createdAt: true,
    },
  },
} satisfies Prisma.SellerOrderInclude;

export type SellerOrderWithDetails = Prisma.SellerOrderGetPayload<{
  include: typeof sellerOrderInclude;
}>;

export type SellerOrderListItem = Prisma.SellerOrderGetPayload<{
  include: typeof sellerOrderListInclude;
}>;

export async function findByIdForSeller(
  id: string,
  sellerId: string,
): Promise<SellerOrderWithDetails | null> {
  return prisma.sellerOrder.findFirst({
    // Unpaid (PENDING_PAYMENT) orders are never seller-visible.
    where: { id, sellerId, status: { not: "PENDING_PAYMENT" } },
    include: sellerOrderInclude,
  });
}

export async function lockByIdForSeller(
  tx: PrismaTransactionClient,
  id: string,
  sellerId: string,
): Promise<SellerOrderWithDetails | null> {
  await tx.$queryRaw`SELECT "id" FROM "seller_orders" WHERE "id" = ${id} AND "sellerId" = ${sellerId} FOR UPDATE`;
  return tx.sellerOrder.findFirst({
    where: { id, sellerId, status: { not: "PENDING_PAYMENT" } },
    include: sellerOrderInclude,
  });
}

export async function findByIdForSellerInTx(
  tx: PrismaTransactionClient,
  id: string,
  sellerId: string,
): Promise<SellerOrderWithDetails | null> {
  return tx.sellerOrder.findFirst({
    where: { id, sellerId },
    include: sellerOrderInclude,
  });
}

export async function listBySeller(params: {
  sellerId: string;
  status?: string;
  cursor?: string;
  limit: number;
}): Promise<CursorPaginationResult<SellerOrderListItem>> {
  const where: Prisma.SellerOrderWhereInput = { sellerId: params.sellerId };
  // Unpaid orders are never seller-visible, even if PENDING_PAYMENT is asked for.
  if (params.status && params.status !== "PENDING_PAYMENT") {
    where.status = params.status as NonNullable<
      Prisma.SellerOrderWhereInput["status"]
    >;
  } else {
    where.status = { not: "PENDING_PAYMENT" };
  }
  if (params.cursor) {
    const decoded = decodeCursor(params.cursor);
    const createdAt = new Date(decoded.v);
    where.OR = [
      { createdAt: { lt: createdAt } },
      { createdAt, id: { lt: decoded.id } },
    ];
  }

  const rows = await prisma.sellerOrder.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: params.limit + 1,
    include: sellerOrderListInclude,
  });
  const hasMore = rows.length > params.limit;
  const data = hasMore ? rows.slice(0, params.limit) : rows;
  const last = data[data.length - 1];
  return {
    data,
    hasMore,
    nextCursor: last
      ? encodeCursor(last.createdAt.toISOString(), last.id)
      : null,
  };
}

export async function updateStatus(
  tx: PrismaTransactionClient,
  id: string,
  data: {
    status:
      | "PENDING_PAYMENT"
      | "PAID"
      | "PROCESSING"
      | "SHIPPED"
      | "DELIVERED"
      | "CANCELLED"
      | "REFUNDED";
  },
): Promise<SellerOrderWithDetails> {
  return tx.sellerOrder.update({
    where: { id },
    data,
    include: sellerOrderInclude,
  });
}

export async function updateManyForOrder(
  tx: PrismaTransactionClient,
  orderId: string,
  where: Prisma.SellerOrderWhereInput,
  data: Prisma.SellerOrderUpdateManyMutationInput,
): Promise<number> {
  const result = await tx.sellerOrder.updateMany({
    where: { orderId, ...where },
    data,
  });
  return result.count;
}

export async function listByOrderId(
  orderId: string,
  tx?: PrismaTransactionClient,
): Promise<SellerOrderWithDetails[]> {
  const db = tx ?? prisma;
  return db.sellerOrder.findMany({
    where: { orderId },
    include: sellerOrderInclude,
    orderBy: { createdAt: "asc" },
  });
}

export async function countByOrderAndStatuses(
  orderId: string,
  statuses: Array<
    "PENDING_PAYMENT" | "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED"
  >,
  tx?: PrismaTransactionClient,
): Promise<number> {
  const db = tx ?? prisma;
  return db.sellerOrder.count({
    where: { orderId, status: { in: statuses } },
  });
}
