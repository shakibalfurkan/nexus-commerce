import { ConflictError, ServiceUnavailableError } from "@nexus/errors";
import type { Payment } from "../../generated/prisma/client.js";
import { prisma, type PrismaTransactionClient } from "../../lib/prisma.js";
import logger from "../../utils/logger.js";
import * as PaymentLedgerRepository from "../../repositories/paymentLedger.js";
import * as PaymentRepository from "../../repositories/payment.js";
import type { PaymentWithLedger } from "../../repositories/payment.js";
import { PaymentProviderError } from "./paymentProviderError.js";
import { getPaymentProvider } from "./paymentProvider.js";
import type { PaymentIntentResponseDTO } from "./payment.dto.js";
import type {
  PaymentProvider,
  ProviderPaymentIntentStatus,
  ProviderRefund,
  RefundPaymentInput,
  RetrievedPaymentIntent,
} from "./payment.interface.js";

/**
 * Payments module boundary. Orders code calls only this service/DTOs; Stripe
 * SDK types and the payments repositories never leak outside the module.
 */

function provider(): PaymentProvider {
  return getPaymentProvider();
}

function mapProviderError(error: unknown): ServiceUnavailableError {
  if (error instanceof PaymentProviderError) {
    logger.error("Payment provider request failed — failing closed", {
      code: error.code,
      retryable: error.retryable,
    });
  } else {
    logger.error("Payment provider request failed — failing closed", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return new ServiceUnavailableError(
    "Payment provider is temporarily unavailable",
    "PAYMENT_PROVIDER_UNAVAILABLE",
  );
}

async function retrieveValidatedIntent(
  providerPaymentId: string,
  payment: Payment,
): Promise<RetrievedPaymentIntent> {
  let retrieved: RetrievedPaymentIntent;
  try {
    retrieved = await provider().retrievePaymentIntent(providerPaymentId);
  } catch (error) {
    throw mapProviderError(error);
  }
  if (
    retrieved.providerPaymentId !== providerPaymentId ||
    retrieved.amountMinor !== payment.amountMinor ||
    retrieved.currency !== payment.currency
  ) {
    logger.error("Payment intent does not match stored payment", {
      paymentId: payment.id,
      providerPaymentId,
    });
    throw new ServiceUnavailableError(
      "Payment provider returned inconsistent payment data",
      "PAYMENT_PROVIDER_MISMATCH",
    );
  }
  return retrieved;
}

async function createValidatedIntent(
  payment: Payment,
  orderId: string,
  idempotencyKey: string,
): Promise<{ providerPaymentId: string; retrieved: RetrievedPaymentIntent }> {
  let providerPaymentId: string;
  try {
    const created = await provider().createPaymentIntent({
      orderId,
      paymentId: payment.id,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      idempotencyKey,
    });
    providerPaymentId = created.providerPaymentId;
  } catch (error) {
    throw mapProviderError(error);
  }
  // The client secret is read back from Stripe via retrieve; it is never
  // accepted from a create response and never persisted in order_db.
  const retrieved = await retrieveValidatedIntent(providerPaymentId, payment);
  return { providerPaymentId, retrieved };
}

function toIntentDTO(
  payment: Payment,
  providerPaymentId: string,
  retrieved: RetrievedPaymentIntent,
): PaymentIntentResponseDTO {
  return {
    paymentId: payment.id,
    orderId: payment.orderId,
    provider: payment.provider,
    providerPaymentId,
    clientSecret: retrieved.clientSecret,
    status: retrieved.status,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
  };
}

export type OrderPayableGuard = (
  tx: PrismaTransactionClient,
) => Promise<void>;

/**
 * Resume the current provider intent, creating a new one when none exists or
 * when the previous intent was canceled. Stripe idempotency keys are stable
 * per payment + attempted previous intent id, so retries and concurrent `/pay`
 * calls converge on the same intent. No client secret is stored.
 */
async function preparePaymentIntent(params: {
  payment: Payment;
  orderId: string;
  assertOrderPayable: OrderPayableGuard;
}): Promise<PaymentIntentResponseDTO> {
  const { payment, orderId, assertOrderPayable } = params;

  if (payment.status === "SUCCEEDED" || payment.status === "REFUNDED") {
    throw new ConflictError(
      "Payment has already been completed",
      "PAYMENT_ALREADY_COMPLETED",
    );
  }

  if (payment.providerPaymentId) {
    const retrieved = await retrieveValidatedIntent(
      payment.providerPaymentId,
      payment,
    );
    if (retrieved.status !== "canceled") {
      return toIntentDTO(payment, payment.providerPaymentId, retrieved);
    }
    return createAndAttachIntent({
      payment,
      orderId,
      expectedPrevious: payment.providerPaymentId,
      assertOrderPayable,
    });
  }

  return createAndAttachIntent({
    payment,
    orderId,
    expectedPrevious: null,
    assertOrderPayable,
  });
}

async function createAndAttachIntent(params: {
  payment: Payment;
  orderId: string;
  expectedPrevious: string | null;
  assertOrderPayable: OrderPayableGuard;
}): Promise<PaymentIntentResponseDTO> {
  const { payment, orderId, expectedPrevious, assertOrderPayable } = params;
  const idempotencyKey = expectedPrevious
    ? `pay-intent:${payment.id}:replace:${expectedPrevious}`
    : `pay-intent:${payment.id}:initial`;

  const { providerPaymentId, retrieved } = await createValidatedIntent(
    payment,
    orderId,
    idempotencyKey,
  );

  const updated = await prisma.$transaction(async (tx) => {
    await assertOrderPayable(tx);
    return PaymentRepository.swapProviderIntent(
      tx,
      payment.id,
      expectedPrevious,
      providerPaymentId,
      ["PENDING", "CANCELLED"],
    );
  });

  if (updated === 1) {
    return toIntentDTO(payment, providerPaymentId, retrieved);
  }

  // A concurrent `/pay` call won the CAS. Converge on the persisted intent
  // rather than returning an unattached provider id.
  const fresh = await PaymentRepository.findById(payment.id);
  if (!fresh) {
    throw new ServiceUnavailableError(
      "Payment record disappeared during intent creation",
      "PAYMENT_MISSING",
    );
  }
  if (fresh.status === "SUCCEEDED" || fresh.status === "REFUNDED") {
    throw new ConflictError(
      "Payment has already been completed",
      "PAYMENT_ALREADY_COMPLETED",
    );
  }
  if (!fresh.providerPaymentId) {
    throw new ConflictError(
      "Payment state changed concurrently, please retry",
      "PAYMENT_RETRY",
    );
  }
  const freshRetrieved = await retrieveValidatedIntent(
    fresh.providerPaymentId,
    fresh,
  );
  if (freshRetrieved.status === "canceled") {
    return createAndAttachIntent({
      payment: fresh,
      orderId,
      expectedPrevious: fresh.providerPaymentId,
      assertOrderPayable,
    });
  }
  return toIntentDTO(fresh, fresh.providerPaymentId, freshRetrieved);
}

async function refundProviderPayment(
  input: RefundPaymentInput,
): Promise<ProviderRefund> {
  let refund: ProviderRefund;
  try {
    refund = await provider().refundPayment(input);
  } catch (error) {
    throw mapProviderError(error);
  }
  if (
    refund.amountMinor !== input.amountMinor ||
    refund.currency !== input.currency.toUpperCase()
  ) {
    logger.error("Payment provider returned mismatched refund", {
      providerRefundId: refund.providerRefundId,
    });
    throw new ServiceUnavailableError(
      "Payment provider returned inconsistent refund data",
      "PAYMENT_PROVIDER_MISMATCH",
    );
  }
  return refund;
}

function verifyProviderWebhook(
  payload: Buffer,
  signature: string,
): ReturnType<PaymentProvider["verifyWebhook"]> {
  return provider().verifyWebhook(payload, signature);
}

async function createPending(
  tx: PrismaTransactionClient,
  data: PaymentRepository.CreatePaymentRecord,
): Promise<PaymentWithLedger> {
  return PaymentRepository.createPending(tx, data);
}

async function findByProviderPaymentId(
  providerPaymentId: string,
): Promise<PaymentWithLedger | null> {
  return PaymentRepository.findByProviderPaymentId(providerPaymentId);
}

async function lockByOrderId(
  tx: PrismaTransactionClient,
  orderId: string,
): Promise<PaymentWithLedger | null> {
  return PaymentRepository.lockByOrderId(tx, orderId);
}

async function markFailed(
  tx: PrismaTransactionClient,
  paymentId: string,
  failureReason: string,
  failedAt: Date,
): Promise<number> {
  return PaymentRepository.markFailed(tx, paymentId, failureReason, failedAt);
}

async function markCancelled(
  tx: PrismaTransactionClient,
  paymentId: string,
): Promise<number> {
  return PaymentRepository.markCancelled(tx, paymentId);
}

async function markSucceeded(
  tx: PrismaTransactionClient,
  paymentId: string,
  succeededAt: Date,
): Promise<number> {
  return PaymentRepository.markSucceeded(tx, paymentId, succeededAt);
}

async function markRefunded(
  tx: PrismaTransactionClient,
  paymentId: string,
  providerRefundId: string | null,
  refundedAt: Date,
): Promise<number> {
  return PaymentRepository.markRefunded(
    tx,
    paymentId,
    providerRefundId,
    refundedAt,
  );
}

async function markLateRefunded(
  tx: PrismaTransactionClient,
  paymentId: string,
  providerRefundId: string | null,
  succeededAt: Date,
  refundedAt: Date,
): Promise<number> {
  return PaymentRepository.markLateRefunded(
    tx,
    paymentId,
    providerRefundId,
    succeededAt,
    refundedAt,
  );
}

async function appendCharge(
  tx: PrismaTransactionClient,
  data: {
    paymentId: string;
    orderId: string;
    amountMinor: number;
    currency: string;
    providerReference: string | null;
    idempotencyKey: string;
  },
) {
  return PaymentLedgerRepository.append(tx, { ...data, type: "CHARGE" });
}

async function appendRefund(
  tx: PrismaTransactionClient,
  data: {
    paymentId: string;
    orderId: string;
    amountMinor: number;
    currency: string;
    providerReference: string | null;
    idempotencyKey: string;
  },
) {
  return PaymentLedgerRepository.append(tx, { ...data, type: "REFUND" });
}

export type { ProviderPaymentIntentStatus };

export const PaymentService = {
  createPending,
  findByProviderPaymentId,
  lockByOrderId,
  preparePaymentIntent,
  refundProviderPayment,
  verifyProviderWebhook,
  markFailed,
  markCancelled,
  markSucceeded,
  markRefunded,
  markLateRefunded,
  appendCharge,
  appendRefund,
};
