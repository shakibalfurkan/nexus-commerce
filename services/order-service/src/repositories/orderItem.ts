import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";

/**
 * Derived reservation quantities for inventory availability.
 *
 * There is no `reserved` column: a unit is reserved only while it belongs to
 * a `PENDING_PAYMENT` order whose `expiresAt` is still in the future. Expired
 * holds stop counting automatically even before lazy cancellation runs, which
 * removes a whole class of reservation-drift bugs.
 */
export async function sumActiveReservations(
  productIds: string[],
  now: Date,
  tx?: PrismaTransactionClient,
): Promise<Map<string, number>> {
  const unique = [...new Set(productIds)];
  const result = new Map<string, number>();
  if (unique.length === 0) return result;

  const db = tx ?? prisma;
  const grouped = await db.orderItem.groupBy({
    by: ["productId"],
    where: {
      productId: { in: unique },
      order: {
        is: {
          status: "PENDING_PAYMENT",
          expiresAt: { gt: now },
        },
      },
    },
    _sum: { quantity: true },
  });

  for (const row of grouped) {
    result.set(row.productId, row._sum.quantity ?? 0);
  }
  return result;
}

export async function sumActiveReservationsForProduct(
  productId: string,
  now: Date,
  tx?: PrismaTransactionClient,
): Promise<number> {
  const reservations = await sumActiveReservations([productId], now, tx);
  return reservations.get(productId) ?? 0;
}

export type { Prisma } from "../generated/prisma/client.js";
