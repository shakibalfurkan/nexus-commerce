import { BadRequestError, ConflictError, InternalServerError } from "@nexus/errors";
import config from "../../config/index.js";
import { prisma } from "../../lib/prisma.js";
import logger from "../../utils/logger.js";
import * as InventoryRepository from "../../repositories/inventory.js";
import * as OrderRepository from "../../repositories/order.js";
import * as SellerOrderRepository from "../../repositories/sellerOrder.js";
import * as WebhookEventRepository from "../../repositories/webhookEvent.js";
import {
  writeOrderPaid,
  writeOrderRefunded,
  writePaymentFailed,
  writePaymentRefunded,
  writePaymentSucceeded,
} from "../../events/domainEvents.js";
import { triggerOutbox } from "../../events/outboxPoller.js";
import type {
  ProviderWebhookEvent,
} from "./payment.interface.js";
import { PaymentService } from "./payment.service.js";
import { PaymentProviderError } from "./paymentProviderError.js";

type SucceededWebhookEvent = Extract<
  ProviderWebhookEvent,
  { type: "payment_intent.succeeded" }
>;
type FailedWebhookEvent = Extract<
  ProviderWebhookEvent,
  { type: "payment_intent.payment_failed" }
>;
type CanceledWebhookEvent = Extract<
  ProviderWebhookEvent,
  { type: "payment_intent.canceled" }
>;

export type WebhookOutcome =
  | "processed"
  | "duplicate"
  | "ignored";

export interface WebhookResult {
  received: true;
  eventId: string;
  eventType: string;
  outcome: WebhookOutcome;
}

const PROVIDER = config.payment.provider;

function verifyWebhookEvent(
  payload: Buffer | undefined,
  signature: string | undefined,
): ProviderWebhookEvent {
  if (!Buffer.isBuffer(payload) || payload.length === 0) {
    throw new BadRequestError(
      "Raw webhook payload is required",
      "payload",
    );
  }
  if (!signature) {
    throw new BadRequestError(
      "Missing Stripe-Signature header",
      "stripe-signature",
    );
  }

  try {
    return PaymentService.verifyProviderWebhook(payload, signature);
  } catch (error) {
    if (error instanceof PaymentProviderError) {
      logger.warn("Rejected Stripe webhook with invalid signature", {
        code: error.code,
      });
    }
    throw new BadRequestError(
      "Invalid Stripe webhook signature",
      "stripe-signature",
    );
  }
}

async function recordOnly(
  event: ProviderWebhookEvent,
): Promise<WebhookOutcome> {
  return prisma.$transaction(async (tx) => {
    const inserted = await WebhookEventRepository.createIfNew(
      tx,
      PROVIDER,
      event.id,
      event.rawType,
    );
    return inserted ? "processed" : "duplicate";
  });
}

interface LatePaymentInspection {
  orderId: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  providerPaymentId: string;
}

type SucceededInspection =
  | { kind: "paid" }
  | { kind: "duplicate" }
  | { kind: "ignored" }
  | ({ kind: "late" } & LatePaymentInspection);

function assertEventMatchesPayment(
  payment: { amountMinor: number; currency: string },
  event: { amountMinor: number; currency: string },
  eventId: string,
): void {
  if (
    payment.amountMinor !== event.amountMinor ||
    payment.currency !== event.currency
  ) {
    logger.error("Stripe webhook amount/currency does not match payment", {
      eventId,
      expectedAmountMinor: payment.amountMinor,
      expectedCurrency: payment.currency,
      receivedAmountMinor: event.amountMinor,
      receivedCurrency: event.currency,
    });
    throw new BadRequestError(
      "Webhook amount or currency does not match payment",
      "payment",
    );
  }
}

/**
 * Late payment: the provider really charged a customer whose order had
 * already expired or been cancelled. Refund at the provider outside the DB
 * transaction with a deterministic idempotency key, then record both the
 * CHARGE and REFUND ledger legs, mark the payment/order REFUNDED, and emit
 * events in one transaction. Stock is never decremented for a late payment.
 */
async function settleLatePayment(
  event: SucceededWebhookEvent,
  inspection: LatePaymentInspection,
): Promise<WebhookOutcome> {
  const refundKey = `order:refund:late:${inspection.paymentId}`;

  const refund = await PaymentService.refundProviderPayment({
    providerPaymentId: inspection.providerPaymentId,
    amountMinor: inspection.amountMinor,
    currency: inspection.currency,
    idempotencyKey: refundKey,
    metadata: {
      orderId: inspection.orderId,
      paymentId: inspection.paymentId,
      reason: "LATE_PAYMENT",
    },
  });

  const outcome = await prisma.$transaction(async (tx) => {
    const lockedOrder = await OrderRepository.lockById(tx, inspection.orderId);
    const lockedPayment = await PaymentService.lockByOrderId(
      tx,
      inspection.orderId,
    );
    if (!lockedOrder || !lockedPayment) {
      throw new InternalServerError("Payment references a missing order");
    }

    const inserted = await WebhookEventRepository.createIfNew(
      tx,
      PROVIDER,
      event.id,
      event.rawType,
    );
    if (!inserted) return "duplicate" as const;

    if (lockedPayment.providerPaymentId !== inspection.providerPaymentId) {
      logger.error(
        "Payment intent changed between late-payment inspection and settlement",
        { paymentId: lockedPayment.id, providerPaymentId: inspection.providerPaymentId },
      );
      return "ignored" as const;
    }
    if (lockedPayment.status === "REFUNDED") {
      return "duplicate" as const;
    }

    const now = new Date();
    const stillLate =
      lockedOrder.status === "CANCELLED" ||
      (lockedOrder.status === "PENDING_PAYMENT" &&
        lockedOrder.expiresAt.getTime() <= now.getTime());
    if (
      !stillLate ||
      lockedPayment.status === "SUCCEEDED" ||
      lockedOrder.status === "PAID" ||
      lockedOrder.status === "COMPLETED"
    ) {
      // The first inspection classified this charge as late and we have
      // already refunded at the provider; reaching this branch means local
      // state changed inconsistently and needs manual review.
      throw new InternalServerError(
        "Late payment order state changed before settlement",
      );
    }

    const marked = await PaymentService.markLateRefunded(
      tx,
      lockedPayment.id,
      refund.providerRefundId,
      now,
      now,
    );
    if (marked !== 1) {
      throw new ConflictError(
        "Payment is not refundable in its current state",
        "PAYMENT_NOT_REFUNDABLE",
      );
    }

    await PaymentService.appendCharge(tx, {
      paymentId: lockedPayment.id,
      orderId: lockedOrder.id,
      amountMinor: lockedPayment.amountMinor,
      currency: lockedPayment.currency,
      providerReference: inspection.providerPaymentId,
      idempotencyKey: `order:charge:${lockedPayment.id}`,
    });
    await PaymentService.appendRefund(tx, {
      paymentId: lockedPayment.id,
      orderId: lockedOrder.id,
      amountMinor: lockedPayment.amountMinor,
      currency: lockedPayment.currency,
      providerReference: refund.providerRefundId,
      idempotencyKey: refundKey,
    });

    await OrderRepository.updateOrder(tx, lockedOrder.id, {
      status: "REFUNDED",
      refundedAt: now,
    });
    await SellerOrderRepository.updateManyForOrder(
      tx,
      lockedOrder.id,
      {},
      { status: "CANCELLED" },
    );

    await writeOrderRefunded(tx, {
      orderId: lockedOrder.id,
      orderNumber: lockedOrder.orderNumber,
      userId: lockedOrder.userId,
      paymentId: lockedPayment.id,
      amountMinor: lockedPayment.amountMinor,
      currency: lockedPayment.currency,
      reason: "LATE_PAYMENT",
      refundedAt: now.toISOString(),
    });
    await writePaymentRefunded(tx, {
      paymentId: lockedPayment.id,
      orderId: lockedOrder.id,
      userId: lockedOrder.userId,
      amountMinor: lockedPayment.amountMinor,
      currency: lockedPayment.currency,
      provider: lockedPayment.provider,
      providerRefundId: refund.providerRefundId,
      reason: "LATE_PAYMENT",
      refundedAt: now.toISOString(),
    });

    return "processed" as const;
  });

  if (outcome === "processed") triggerOutbox();
  logger.info("Late payment refunded", {
    eventId: event.id,
    orderId: inspection.orderId,
    paymentId: inspection.paymentId,
    outcome,
  });
  return outcome;
}

async function processSucceeded(
  event: SucceededWebhookEvent,
): Promise<WebhookOutcome> {
  const providerPaymentId = event.data.providerPaymentId;
  const payment = await PaymentService.findByProviderPaymentId(
    providerPaymentId,
  );
  if (!payment) {
    logger.error(
      "Stripe payment succeeded for an unknown PaymentIntent — ignoring",
      { eventId: event.id, providerPaymentId },
    );
    return recordOnly(event);
  }

  const now = new Date();
  const inspection: SucceededInspection = await prisma.$transaction(
    async (tx) => {
      const lockedOrder = await OrderRepository.lockById(tx, payment.orderId);
      const lockedPayment = await PaymentService.lockByOrderId(
        tx,
        payment.orderId,
      );
      if (!lockedOrder || !lockedPayment) {
        throw new InternalServerError("Payment references a missing order");
      }

      assertEventMatchesPayment(
        lockedPayment,
        {
          amountMinor: event.data.amountMinor,
          currency: event.data.currency,
        },
        event.id,
      );

      if (lockedPayment.providerPaymentId !== providerPaymentId) {
        logger.warn(
          "Stripe succeeded webhook is for a replaced PaymentIntent — ignoring",
          { eventId: event.id, providerPaymentId },
        );
        await WebhookEventRepository.createIfNew(
          tx,
          PROVIDER,
          event.id,
          event.rawType,
        );
        return { kind: "ignored" };
      }

      if (
        await WebhookEventRepository.hasProcessed(PROVIDER, event.id, tx)
      ) {
        return { kind: "duplicate" };
      }

      if (
        lockedPayment.status === "SUCCEEDED" ||
        lockedPayment.status === "REFUNDED"
      ) {
        await WebhookEventRepository.createIfNew(
          tx,
          PROVIDER,
          event.id,
          event.rawType,
        );
        return { kind: "duplicate" };
      }

      const expiredOrCancelled =
        lockedOrder.status === "CANCELLED" ||
        (lockedOrder.status === "PENDING_PAYMENT" &&
          lockedOrder.expiresAt.getTime() <= now.getTime());

      if (expiredOrCancelled) {
        // Do not claim webhook_events yet: the provider refund happens outside
        // this transaction and the final settlement records dedupe atomically.
        return {
          kind: "late",
          orderId: lockedOrder.id,
          paymentId: lockedPayment.id,
          amountMinor: lockedPayment.amountMinor,
          currency: lockedPayment.currency,
          providerPaymentId,
        };
      }

      if (lockedOrder.status !== "PENDING_PAYMENT") {
        await WebhookEventRepository.createIfNew(
          tx,
          PROVIDER,
          event.id,
          event.rawType,
        );
        return { kind: "ignored" };
      }
      if (lockedPayment.status !== "PENDING") {
        // CANCELLED can only be reached from a provider cancellation event for
        // this intent (otherwise the order itself was canceled/expired and the
        // late branch above handled the charge). Acknowledge and record instead
        // of returning a retryable error forever.
        await WebhookEventRepository.createIfNew(
          tx,
          PROVIDER,
          event.id,
          event.rawType,
        );
        return { kind: "ignored" };
      }

      const inserted = await WebhookEventRepository.createIfNew(
        tx,
        PROVIDER,
        event.id,
        event.rawType,
      );
      if (!inserted) return { kind: "duplicate" };

      const qtyByProduct = new Map<string, number>();
      for (const item of lockedOrder.items) {
        qtyByProduct.set(
          item.productId,
          (qtyByProduct.get(item.productId) ?? 0) + item.quantity,
        );
      }
      const productIds = [...qtyByProduct.keys()].sort();
      const inventoryRows = await InventoryRepository.lockByProductIds(
        tx,
        productIds,
      );
      if (inventoryRows.length !== productIds.length) {
        throw new InternalServerError(
          "Reserved inventory row is missing for paid order",
        );
      }
      for (const productId of productIds) {
        const quantity = qtyByProduct.get(productId) ?? 0;
        const affected = await InventoryRepository.decrementStock(
          tx,
          productId,
          quantity,
        );
        if (affected !== 1) {
          throw new InternalServerError(
            "Reserved stock is insufficient for paid order",
          );
        }
      }

      const paidAt = new Date();
      await OrderRepository.updateOrder(tx, lockedOrder.id, {
        status: "PAID",
        paidAt,
      });
      await SellerOrderRepository.updateManyForOrder(
        tx,
        lockedOrder.id,
        { status: "PENDING_PAYMENT" },
        { status: "PAID" },
      );

      const marked = await PaymentService.markSucceeded(
        tx,
        lockedPayment.id,
        paidAt,
      );
      if (marked !== 1) {
        throw new ConflictError(
          "Payment is no longer pending",
          "PAYMENT_NOT_PENDING",
        );
      }

      await PaymentService.appendCharge(tx, {
        paymentId: lockedPayment.id,
        orderId: lockedOrder.id,
        amountMinor: lockedPayment.amountMinor,
        currency: lockedPayment.currency,
        providerReference: providerPaymentId,
        idempotencyKey: `order:charge:${lockedPayment.id}`,
      });

      await writeOrderPaid(tx, {
        orderId: lockedOrder.id,
        orderNumber: lockedOrder.orderNumber,
        userId: lockedOrder.userId,
        paymentId: lockedPayment.id,
        currency: lockedOrder.currency,
        totalAmountMinor: lockedOrder.totalAmountMinor,
        paidAt: paidAt.toISOString(),
      });
      await writePaymentSucceeded(tx, {
        paymentId: lockedPayment.id,
        orderId: lockedOrder.id,
        orderNumber: lockedOrder.orderNumber,
        userId: lockedOrder.userId,
        amountMinor: lockedPayment.amountMinor,
        currency: lockedPayment.currency,
        provider: lockedPayment.provider,
        providerPaymentId,
        succeededAt: paidAt.toISOString(),
      });

      return { kind: "paid" };
    },
  );

  if (inspection.kind === "paid") {
    triggerOutbox();
    return "processed";
  }
  if (inspection.kind === "late") {
    return settleLatePayment(event, inspection);
  }
  return inspection.kind;
}

async function processFailed(
  event: FailedWebhookEvent,
): Promise<WebhookOutcome> {
  const providerPaymentId = event.data.providerPaymentId;
  const payment = await PaymentService.findByProviderPaymentId(
    providerPaymentId,
  );
  if (!payment) {
    logger.warn("Stripe payment failure for an unknown PaymentIntent", {
      eventId: event.id,
      providerPaymentId,
    });
    return recordOnly(event);
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const lockedOrder = await OrderRepository.lockById(tx, payment.orderId);
    const lockedPayment = await PaymentService.lockByOrderId(
      tx,
      payment.orderId,
    );
    if (!lockedOrder || !lockedPayment) {
      throw new InternalServerError("Payment references a missing order");
    }

    assertEventMatchesPayment(
      lockedPayment,
      {
        amountMinor: event.data.amountMinor,
        currency: event.data.currency,
      },
      event.id,
    );

    const inserted = await WebhookEventRepository.createIfNew(
      tx,
      PROVIDER,
      event.id,
      event.rawType,
    );
    if (!inserted) return "duplicate" as const;

    if (lockedPayment.providerPaymentId !== providerPaymentId) {
      return "ignored" as const;
    }
    if (
      lockedPayment.status !== "PENDING" ||
      lockedOrder.status !== "PENDING_PAYMENT"
    ) {
      return "ignored" as const;
    }

    const now = new Date();
    const failureReason =
      event.data.failureReason.trim().slice(0, 500) || "payment_failed";
    const marked = await PaymentService.markFailed(
      tx,
      lockedPayment.id,
      failureReason,
      now,
    );
    if (marked !== 1) {
      return "ignored" as const;
    }

    await writePaymentFailed(tx, {
      paymentId: lockedPayment.id,
      orderId: lockedOrder.id,
      userId: lockedOrder.userId,
      amountMinor: lockedPayment.amountMinor,
      currency: lockedPayment.currency,
      provider: lockedPayment.provider,
      providerPaymentId,
      failureReason,
      failedAt: now.toISOString(),
    });
    return "processed" as const;
  });

  if (outcome === "processed") triggerOutbox();
  return outcome;
}

async function processCanceled(
  event: CanceledWebhookEvent,
): Promise<WebhookOutcome> {
  const providerPaymentId = event.data.providerPaymentId;
  const payment = await PaymentService.findByProviderPaymentId(
    providerPaymentId,
  );
  if (!payment) {
    logger.warn("Stripe cancellation for an unknown PaymentIntent", {
      eventId: event.id,
      providerPaymentId,
    });
    return recordOnly(event);
  }

  return prisma.$transaction(async (tx) => {
    const lockedPayment = await PaymentService.lockByOrderId(
      tx,
      payment.orderId,
    );
    if (!lockedPayment) {
      throw new InternalServerError("Payment references a missing order");
    }
    const inserted = await WebhookEventRepository.createIfNew(
      tx,
      PROVIDER,
      event.id,
      event.rawType,
    );
    if (!inserted) return "duplicate" as const;

    if (lockedPayment.providerPaymentId !== providerPaymentId) {
      return "ignored" as const;
    }
    if (lockedPayment.status !== "PENDING") {
      return "ignored" as const;
    }
    const marked = await PaymentService.markCancelled(tx, lockedPayment.id);
    return marked === 1 ? ("processed" as const) : ("ignored" as const);
  });
}

/**
 * Verifies the Stripe signature over the exact raw body before any JSON
 * parsing, deduplicates in `webhook_events`, and applies idempotent state
 * transitions. Every event this endpoint recognizes is fully handled or
 * explicitly ignored; Stripe only retries on thrown transport/database errors.
 */
async function handleWebhook(
  payload: Buffer | undefined,
  signature: string | undefined,
): Promise<WebhookResult> {
  const event = verifyWebhookEvent(payload, signature);
  let outcome: WebhookOutcome;

  switch (event.type) {
    case "payment_intent.succeeded":
      outcome = await processSucceeded(event);
      break;
    case "payment_intent.payment_failed":
      outcome = await processFailed(event);
      break;
    case "payment_intent.canceled":
      outcome = await processCanceled(event);
      break;
    default:
      outcome = await recordOnly(event);
      break;
  }

  return {
    received: true,
    eventId: event.id,
    eventType: event.rawType,
    outcome,
  };
}

export const WebhookService = {
  handleWebhook,
};
