import type { PaymentLedgerEntry } from "../generated/prisma/client.js";
import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";

/**
 * Append-only ledger repository: insert + read only. There are deliberately
 * no update/delete functions here, and the database trigger in
 * `prisma/constraints.sql` rejects UPDATE/DELETE even from raw SQL.
 */

export interface AppendLedgerEntryRecord {
  paymentId: string;
  orderId: string;
  type: "CHARGE" | "REFUND";
  amountMinor: number;
  currency: string;
  providerReference: string | null;
  idempotencyKey: string;
}

export async function append(
  tx: PrismaTransactionClient,
  data: AppendLedgerEntryRecord,
): Promise<PaymentLedgerEntry> {
  return tx.paymentLedgerEntry.create({ data });
}

export async function findByPaymentId(
  paymentId: string,
  tx?: PrismaTransactionClient,
): Promise<PaymentLedgerEntry[]> {
  const db = tx ?? prisma;
  return db.paymentLedgerEntry.findMany({
    where: { paymentId },
    orderBy: { createdAt: "asc" },
  });
}
