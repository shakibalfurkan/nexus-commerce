import {
  OrderCreatedEventSchema,
  OrderDomainEventTypes,
  OrderCancelledEventSchema,
  OrderFulfilledEventSchema,
  OrderPaidEventSchema,
  OrderRefundedEventSchema,
  PaymentFailedEventSchema,
  PaymentRefundedEventSchema,
  PaymentSucceededEventSchema,
  type OrderCancelledEvent,
  type OrderCreatedEvent,
  type OrderFulfilledEvent,
  type OrderPaidEvent,
  type OrderRefundedEvent,
  type PaymentFailedEvent,
  type PaymentRefundedEvent,
  type PaymentSucceededEvent,
} from "@nexus/event-contracts";
import { emitDomainEvent } from "@nexus/kafka";
import type { PrismaTransactionClient } from "../lib/prisma.js";

/**
 * Transactional outbox writers. Every function validates the inner payload
 * against the shared event-contract schema before inserting the outbox row;
 * callers always pass the same `tx` as the business write. The wire envelope
 * `{ eventType, aggregateId, payload }` is reconstructed by the shared poller.
 */
export async function writeOrderCreated(
  tx: PrismaTransactionClient,
  payload: OrderCreatedEvent["payload"],
): Promise<void> {
  const checked = OrderCreatedEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.ORDER_CREATED,
    aggregateId: checked.orderId,
    payload: checked,
  });
}

export async function writeOrderPaid(
  tx: PrismaTransactionClient,
  payload: OrderPaidEvent["payload"],
): Promise<void> {
  const checked = OrderPaidEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.ORDER_PAID,
    aggregateId: checked.orderId,
    payload: checked,
  });
}

export async function writeOrderCancelled(
  tx: PrismaTransactionClient,
  payload: OrderCancelledEvent["payload"],
): Promise<void> {
  const checked = OrderCancelledEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.ORDER_CANCELLED,
    aggregateId: checked.orderId,
    payload: checked,
  });
}

export async function writeOrderFulfilled(
  tx: PrismaTransactionClient,
  payload: OrderFulfilledEvent["payload"],
): Promise<void> {
  const checked = OrderFulfilledEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.ORDER_FULFILLED,
    aggregateId: checked.orderId,
    payload: checked,
  });
}

export async function writeOrderRefunded(
  tx: PrismaTransactionClient,
  payload: OrderRefundedEvent["payload"],
): Promise<void> {
  const checked = OrderRefundedEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.ORDER_REFUNDED,
    aggregateId: checked.orderId,
    payload: checked,
  });
}

export async function writePaymentSucceeded(
  tx: PrismaTransactionClient,
  payload: PaymentSucceededEvent["payload"],
): Promise<void> {
  const checked = PaymentSucceededEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.PAYMENT_SUCCEEDED,
    aggregateId: checked.paymentId,
    payload: checked,
  });
}

export async function writePaymentFailed(
  tx: PrismaTransactionClient,
  payload: PaymentFailedEvent["payload"],
): Promise<void> {
  const checked = PaymentFailedEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.PAYMENT_FAILED,
    aggregateId: checked.paymentId,
    payload: checked,
  });
}

export async function writePaymentRefunded(
  tx: PrismaTransactionClient,
  payload: PaymentRefundedEvent["payload"],
): Promise<void> {
  const checked = PaymentRefundedEventSchema.shape.payload.parse(payload);
  await emitDomainEvent(tx, {
    eventType: OrderDomainEventTypes.PAYMENT_REFUNDED,
    aggregateId: checked.paymentId,
    payload: checked,
  });
}
