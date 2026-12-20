import type {
  Payment,
  PaymentLedgerEntry,
} from "../../generated/prisma/client.js";
import type { PaymentWithLedger } from "../../repositories/payment.js";
import type { ProviderPaymentIntentStatus } from "./payment.interface.js";

/** Payment summary embedded in order responses; never includes secrets. */
export interface PaymentSummaryDTO {
  id: string;
  status: Payment["status"];
  amountMinor: number;
  currency: string;
  provider: string;
  failureReason: string | null;
  failedAt: string | null;
  succeededAt: string | null;
  refundedAt: string | null;
}

export interface PaymentLedgerEntryDTO {
  id: string;
  type: PaymentLedgerEntry["type"];
  amountMinor: number;
  currency: string;
  providerReference: string | null;
  idempotencyKey: string;
  createdAt: string;
}

export interface AdminPaymentDTO extends PaymentSummaryDTO {
  orderId: string;
  providerPaymentId: string | null;
  providerRefundId: string | null;
  createdAt: string;
  updatedAt: string;
  ledgerEntries: PaymentLedgerEntryDTO[];
}

export function toPaymentSummaryDTO(payment: Payment): PaymentSummaryDTO {
  return {
    id: payment.id,
    status: payment.status,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    provider: payment.provider,
    failureReason: payment.failureReason,
    failedAt: payment.failedAt?.toISOString() ?? null,
    succeededAt: payment.succeededAt?.toISOString() ?? null,
    refundedAt: payment.refundedAt?.toISOString() ?? null,
  };
}

export function toAdminPaymentDTO(
  payment: PaymentWithLedger,
): AdminPaymentDTO {
  return {
    ...toPaymentSummaryDTO(payment),
    orderId: payment.orderId,
    providerPaymentId: payment.providerPaymentId,
    providerRefundId: payment.providerRefundId,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
    ledgerEntries: payment.ledgerEntries.map((entry) => ({
      id: entry.id,
      type: entry.type,
      amountMinor: entry.amountMinor,
      currency: entry.currency,
      providerReference: entry.providerReference,
      idempotencyKey: entry.idempotencyKey,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

export interface PaymentIntentResponseDTO {
  paymentId: string;
  orderId: string;
  provider: string;
  providerPaymentId: string;
  clientSecret: string | null;
  status: ProviderPaymentIntentStatus;
  amountMinor: number;
  currency: string;
}

export interface RefundResponseDTO {
  orderId: string;
  orderNumber: string;
  status: "REFUNDED";
  paymentId: string;
  provider: "stripe" | string;
  providerRefundId: string | null;
  amountMinor: number;
  currency: string;
  refundedAt: string;
  restockedSellerOrderIds: string[];
}
