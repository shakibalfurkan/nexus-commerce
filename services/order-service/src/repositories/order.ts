import crypto from "node:crypto";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";
import { decodeCursor, encodeCursor } from "../pagination/cursorPagination.js";
import type { CursorPaginationResult } from "../types/database.types.js";

export const orderDetailsInclude = {
  sellerOrders: {
    orderBy: { createdAt: "asc" as const },
    include: {
      items: { orderBy: { createdAt: "asc" as const } },
    },
  },
  items: { orderBy: { createdAt: "asc" as const } },
  payment: {
    include: {
      ledgerEntries: { orderBy: { createdAt: "asc" as const } },
    },
  },
} satisfies Prisma.OrderInclude;

export type OrderWithDetails = Prisma.OrderGetPayload<{
  include: typeof orderDetailsInclude;
}>;

export interface CreateOrderItemRecord {
  productId: string;
  shopId: string;
  sellerId: string;
  title: string;
  slug: string;
  firstImage: string | null;
  unitPriceMinor: number;
  currency: string;
  quantity: number;
  lineTotalMinor: number;
}

export interface CreateSellerOrderRecord {
  sellerId: string;
  shopId: string;
  subtotalAmountMinor: number;
  items: CreateOrderItemRecord[];
}

export interface CreateOrderRecord {
  orderNumber: string;
  userId: string;
  customerEmail: string;
  currency: string;
  subtotalAmountMinor: number;
  shippingAmountMinor: number;
  totalAmountMinor: number;
  shippingAddress: Prisma.InputJsonValue;
  expiresAt: Date;
  sellerOrders: CreateSellerOrderRecord[];
}

export type OrderMutationData = {
  status?: "PENDING_PAYMENT" | "PAID" | "COMPLETED" | "CANCELLED" | "REFUNDED";
  cancelReason?: string | null;
  cancelledAt?: Date | null;
  paidAt?: Date | null;
  refundedAt?: Date | null;
  completedAt?: Date | null;
};

export async function createOrder(
  tx: PrismaTransactionClient,
  data: CreateOrderRecord,
): Promise<OrderWithDetails> {
  const orderId = crypto.randomUUID();
  const sellerOrders = data.sellerOrders.map((sellerOrder) => ({
    ...sellerOrder,
    id: crypto.randomUUID(),
  }));

  await tx.order.create({
    data: {
      id: orderId,
      orderNumber: data.orderNumber,
      userId: data.userId,
      customerEmail: data.customerEmail,
      currency: data.currency,
      subtotalAmountMinor: data.subtotalAmountMinor,
      shippingAmountMinor: data.shippingAmountMinor,
      totalAmountMinor: data.totalAmountMinor,
      shippingAddress: data.shippingAddress,
      expiresAt: data.expiresAt,
      sellerOrders: {
        create: sellerOrders.map((sellerOrder) => ({
          id: sellerOrder.id,
          sellerId: sellerOrder.sellerId,
          shopId: sellerOrder.shopId,
          subtotalAmountMinor: sellerOrder.subtotalAmountMinor,
        })),
      },
    },
  });

  const itemRows = sellerOrders.flatMap((sellerOrder) =>
    sellerOrder.items.map((item) => ({
      orderId,
      sellerOrderId: sellerOrder.id,
      productId: item.productId,
      shopId: item.shopId,
      sellerId: item.sellerId,
      title: item.title,
      slug: item.slug,
      firstImage: item.firstImage,
      unitPriceMinor: item.unitPriceMinor,
      currency: item.currency,
      quantity: item.quantity,
      lineTotalMinor: item.lineTotalMinor,
    })),
  );

  await tx.orderItem.createMany({ data: itemRows });

  const created = await tx.order.findUnique({
    where: { id: orderId },
    include: orderDetailsInclude,
  });
  if (!created) {
    throw new Error("Created order could not be reloaded");
  }
  return created;
}

export async function findById(
  id: string,
  tx?: PrismaTransactionClient,
): Promise<OrderWithDetails | null> {
  const db = tx ?? prisma;
  return db.order.findUnique({ where: { id }, include: orderDetailsInclude });
}

export async function findOwnedById(
  userId: string,
  id: string,
): Promise<OrderWithDetails | null> {
  return prisma.order.findFirst({
    where: { id, userId },
    include: orderDetailsInclude,
  });
}

/** Lock the order row (`FOR UPDATE`) then return full details inside `tx`. */
export async function lockById(
  tx: PrismaTransactionClient,
  id: string,
): Promise<OrderWithDetails | null> {
  await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${id} FOR UPDATE`;
  return tx.order.findUnique({ where: { id }, include: orderDetailsInclude });
}

export async function updateOrder(
  tx: PrismaTransactionClient,
  id: string,
  data: OrderMutationData,
): Promise<OrderWithDetails> {
  return tx.order.update({
    where: { id },
    data,
    include: orderDetailsInclude,
  });
}

function cursorWhere(
  cursor: string | undefined,
): Prisma.OrderWhereInput | null {
  if (!cursor) return null;
  const decoded = decodeCursor(cursor);
  const createdAt = new Date(decoded.v);
  return {
    OR: [
      { createdAt: { lt: createdAt } },
      { createdAt, id: { lt: decoded.id } },
    ],
  };
}

export async function listByUser(params: {
  userId: string;
  status?: string;
  cursor?: string;
  limit: number;
}): Promise<CursorPaginationResult<OrderWithDetails>> {
  const where: Prisma.OrderWhereInput = { userId: params.userId };
  if (params.status) {
    where.status = params.status as NonNullable<Prisma.OrderWhereInput["status"]>;
  }
  const cursorFilter = cursorWhere(params.cursor);
  if (cursorFilter) where.AND = [cursorFilter];

  const rows = await prisma.order.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: params.limit + 1,
    include: orderDetailsInclude,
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

export async function listAdmin(params: {
  status?: string;
  userId?: string;
  cursor?: string;
  limit: number;
}): Promise<CursorPaginationResult<OrderWithDetails>> {
  const where: Prisma.OrderWhereInput = {};
  if (params.status) {
    where.status = params.status as NonNullable<Prisma.OrderWhereInput["status"]>;
  }
  if (params.userId) where.userId = params.userId;
  const cursorFilter = cursorWhere(params.cursor);
  if (cursorFilter) where.AND = [cursorFilter];

  const rows = await prisma.order.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: params.limit + 1,
    include: orderDetailsInclude,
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

export async function listOverduePendingForUser(
  userId: string,
  now: Date,
): Promise<
  Array<{ id: string; orderNumber: string; userId: string; expiresAt: Date }>
> {
  return prisma.order.findMany({
    where: {
      userId,
      status: "PENDING_PAYMENT",
      expiresAt: { lte: now },
    },
    select: { id: true, orderNumber: true, userId: true, expiresAt: true },
  });
}

export async function findOverduePendingById(
  id: string,
  now: Date,
): Promise<{ id: string } | null> {
  return prisma.order.findFirst({
    where: { id, status: "PENDING_PAYMENT", expiresAt: { lte: now } },
    select: { id: true },
  });
}
