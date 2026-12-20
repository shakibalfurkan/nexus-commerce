import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";

/**
 * Idempotency dedup table for provider webhook deliveries. `createIfNew`
 * returns false when the same provider event id was already recorded.
 * Callers insert inside the same transaction as the state change (except the
 * late-payment two-phase refund, where insertion happens in the final refund
 * transaction so a failed refund can be retried).
 */
export async function createIfNew(
  tx: PrismaTransactionClient,
  provider: string,
  eventId: string,
  eventType: string,
): Promise<boolean> {
  const result = await tx.webhookEvent.createMany({
    data: [{ provider, eventId, eventType }],
    skipDuplicates: true,
  });
  return result.count === 1;
}

export async function hasProcessed(
  provider: string,
  eventId: string,
  tx?: PrismaTransactionClient,
): Promise<boolean> {
  const db = tx ?? prisma;
  const existing = await db.webhookEvent.findUnique({
    where: { provider_eventId: { provider, eventId } },
    select: { id: true },
  });
  return existing !== null;
}
