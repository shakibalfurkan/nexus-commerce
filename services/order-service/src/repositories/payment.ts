import type { Prisma } from "../generated/prisma/client.js";
import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";

/**
 * Payments repository. Only the payments module imports this file; order
 * code talks to PaymentService, keeping the payments boundary explicit.
 */

export const paymentInclude = {
  ledgerEntries: { orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.PaymentInclude;

export type PaymentWithLedger = Prisma.PaymentGetPayload<{
  include: typeof paymentInclude;
}>;

export interface CreatePaymentRecord {
  orderId: string;
  userId: string;
  amountMinor: number;
  currency: string;
  provider: string;
}

export async function createPending(
  tx: PrismaTransactionClient,
  data: CreatePaymentRecord,
): Promise<PaymentWithLedger> {
  return tx.payment.create({
    data: {
      ...data,
      status: "PENDING",
    },
    include: paymentInclude,
  });
}

export async function findByOrderId(
  orderId: string,
  tx?: PrismaTransactionClient,
): Promise<PaymentWithLedger | null> {
  const db = tx ?? prisma;
  return db.payment.findUnique({
    where: { orderId },
    include: paymentInclude,
  });
}

export async function findById(
  id: string,
  tx?: PrismaTransactionClient,
): Promise<PaymentWithLedger | null> {
  const db = tx ?? prisma;
  return db.payment.findUnique({ where: { id }, include: paymentInclude });
}

export async function findByProviderPaymentId(
  providerPaymentId: string,
  tx?: PrismaTransactionClient,
): Promise<PaymentWithLedger | null> {
  const db = tx ?? prisma;
  return db.payment.findUnique({
    where: { providerPaymentId },
    include: paymentInclude,
  });
}

export async function lockByOrderId(
  tx: PrismaTransactionClient,
  orderId: string,
): Promise<PaymentWithLedger | null> {
  await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "orderId" = ${orderId} FOR UPDATE`;
  return tx.payment.findUnique({
    where: { orderId },
    include: paymentInclude,
  });
}

/**
 * Compare-and-set the active provider intent. Used both for the initial
 * `/pay` create (`expectedCurrent = null`) and replacing a canceled intent
 * (`expectedCurrent = oldIntentId`). Returning count lets concurrent `/pay`
 * calls converge on one persisted intent.
 */
export async function swapProviderIntent(
  tx: PrismaTransactionClient,
  paymentId: string,
  expectedCurrent: string | null,
  nextProviderPaymentId: string,
  allowedStatuses: Array<"PENDING" | "CANCELLED">,
): Promise<number> {
  const result = await tx.payment.updateMany({
    where: {
      id: paymentId,
      providerPaymentId: expectedCurrent,
      status: { in: allowedStatuses },
    },
    data: {
      providerPaymentId: nextProviderPaymentId,
      status: "PENDING",
      failureReason: null,
      failedAt: null,
    },
  });
  return result.count;
}

export async function markFailed(
  tx: PrismaTransactionClient,
  paymentId: string,
  failureReason: string,
  failedAt: Date,
): Promise<number> {
  const result = await tx.payment.updateMany({
    where: { id: paymentId, status: "PENDING" },
    data: { failureReason: failureReason.slice(0, 500), failedAt },
  });
  return result.count;
}

export async function markCancelled(
  tx: PrismaTransactionClient,
  paymentId: string,
): Promise<number> {
  const result = await tx.payment.updateMany({
    where: { id: paymentId, status: "PENDING" },
    data: { status: "CANCELLED" },
  });
  return result.count;
}

export async function markSucceeded(
  tx: PrismaTransactionClient,
  paymentId: string,
  succeededAt: Date,
): Promise<number> {
  const result = await tx.payment.updateMany({
    where: { id: paymentId, status: "PENDING" },
    data: {
      status: "SUCCEEDED",
      succeededAt,
      failureReason: null,
      failedAt: null,
    },
  });
  return result.count;
}

export async function markRefunded(
  tx: PrismaTransactionClient,
  paymentId: string,
  providerRefundId: string | null,
  refundedAt: Date,
): Promise<number> {
  const result = await tx.payment.updateMany({
    where: { id: paymentId, status: "SUCCEEDED" },
    data: {
      status: "REFUNDED",
      providerRefundId,
      refundedAt,
    },
  });
  return result.count;
}

/**
 * Late-payment auto-refund settles a provider charge that arrived after the
 * order reservation expired or was canceled. The provider really charged the
 * customer, so the row records both succeeded and refunded timestamps even
 * though it jumps straight to REFUNDED locally.
 */
export async function markLateRefunded(
  tx: PrismaTransactionClient,
  paymentId: string,
  providerRefundId: string | null,
  succeededAt: Date,
  refundedAt: Date,
): Promise<number> {
  const result = await tx.payment.updateMany({
    where: {
      id: paymentId,
      status: { in: ["PENDING", "CANCELLED", "SUCCEEDED"] },
    },
    data: {
      status: "REFUNDED",
      providerRefundId,
      succeededAt,
      refundedAt,
      failureReason: null,
      failedAt: null,
    },
  });
  return result.count;
}
