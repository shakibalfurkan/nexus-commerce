import { z } from "zod";

/**
 * order-service produced order and payment domain events.
 *
 * Entity ids are UUIDs, catalog product/shop ids are Mongo ObjectIds (24-hex),
 * money is integer minor units with an uppercase ISO currency. The outbox
 * envelope stays `{ eventType, aggregateId, payload }`; trace context travels
 * in Kafka headers. Order events use the order id as `aggregateId`; payment
 * events use the payment id so payment consumers get a stable partition key.
 */

export const OrderDomainEventTypes = {
  ORDER_CREATED: "order.created",
  ORDER_PAID: "order.paid",
  ORDER_CANCELLED: "order.cancelled",
  ORDER_FULFILLED: "order.fulfilled",
  ORDER_REFUNDED: "order.refunded",
  PAYMENT_SUCCEEDED: "payment.succeeded",
  PAYMENT_FAILED: "payment.failed",
  PAYMENT_REFUNDED: "payment.refunded",
} as const;

export type TOrderDomainEventType =
  (typeof OrderDomainEventTypes)[keyof typeof OrderDomainEventTypes];

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const moneyMinor = z.number().int().nonnegative();

export const OrderShippingAddressSnapshotSchema = z.object({
  id: z.uuid(),
  label: z.string().nullable(),
  recipientName: z.string().min(1),
  phone: z.string().min(1),
  street: z.string().min(1),
  apartment: z.string().nullable(),
  city: z.string().min(1),
  state: z.string().nullable(),
  postalCode: z.string().min(1),
  country: z.string().regex(/^[A-Z]{2}$/),
  isDefault: z.boolean(),
});

export type OrderShippingAddressSnapshot = z.infer<
  typeof OrderShippingAddressSnapshotSchema
>;

export const OrderEventItemSchema = z.object({
  productId: objectId,
  title: z.string().min(1),
  slug: z.string().min(1),
  firstImage: z.string().nullable(),
  unitPriceMinor: moneyMinor,
  currency,
  quantity: z.number().int().min(1).max(99),
  lineTotalMinor: moneyMinor,
  shopId: objectId,
  sellerId: z.uuid(),
});

export type OrderEventItem = z.infer<typeof OrderEventItemSchema>;

export const OrderCreatedEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.ORDER_CREATED),
  aggregateId: z.uuid(),
  payload: z.object({
    orderId: z.uuid(),
    orderNumber: z.string().min(1),
    userId: z.uuid(),
    customerEmail: z.email(),
    status: z.literal("PENDING_PAYMENT"),
    currency,
    subtotalAmountMinor: moneyMinor,
    shippingAmountMinor: moneyMinor,
    totalAmountMinor: moneyMinor,
    shippingAddress: OrderShippingAddressSnapshotSchema,
    expiresAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    sellerOrders: z
      .array(
        z.object({
          sellerOrderId: z.uuid(),
          sellerId: z.uuid(),
          shopId: objectId,
          subtotalAmountMinor: moneyMinor,
          items: z.array(OrderEventItemSchema).min(1),
        }),
      )
      .min(1),
  }),
});

export type OrderCreatedEvent = z.infer<typeof OrderCreatedEventSchema>;

export const OrderPaidEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.ORDER_PAID),
  aggregateId: z.uuid(),
  payload: z.object({
    orderId: z.uuid(),
    orderNumber: z.string().min(1),
    userId: z.uuid(),
    paymentId: z.uuid(),
    currency,
    totalAmountMinor: moneyMinor,
    paidAt: z.iso.datetime(),
  }),
});

export type OrderPaidEvent = z.infer<typeof OrderPaidEventSchema>;

export const OrderCancelledEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.ORDER_CANCELLED),
  aggregateId: z.uuid(),
  payload: z.object({
    orderId: z.uuid(),
    orderNumber: z.string().min(1),
    userId: z.uuid(),
    reason: z.string().min(1),
    cancelledAt: z.iso.datetime(),
  }),
});

export type OrderCancelledEvent = z.infer<typeof OrderCancelledEventSchema>;

export const OrderFulfilledEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.ORDER_FULFILLED),
  aggregateId: z.uuid(),
  payload: z.object({
    orderId: z.uuid(),
    orderNumber: z.string().min(1),
    userId: z.uuid(),
    completedAt: z.iso.datetime(),
  }),
});

export type OrderFulfilledEvent = z.infer<typeof OrderFulfilledEventSchema>;

export const OrderRefundedEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.ORDER_REFUNDED),
  aggregateId: z.uuid(),
  payload: z.object({
    orderId: z.uuid(),
    orderNumber: z.string().min(1),
    userId: z.uuid(),
    paymentId: z.uuid(),
    amountMinor: moneyMinor,
    currency,
    reason: z.enum(["ADMIN_REFUND", "LATE_PAYMENT"]),
    refundedAt: z.iso.datetime(),
  }),
});

export type OrderRefundedEvent = z.infer<typeof OrderRefundedEventSchema>;

export const PaymentSucceededEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.PAYMENT_SUCCEEDED),
  aggregateId: z.uuid(),
  payload: z.object({
    paymentId: z.uuid(),
    orderId: z.uuid(),
    orderNumber: z.string().min(1),
    userId: z.uuid(),
    amountMinor: moneyMinor,
    currency,
    provider: z.string().min(1),
    providerPaymentId: z.string().min(1),
    succeededAt: z.iso.datetime(),
  }),
});

export type PaymentSucceededEvent = z.infer<
  typeof PaymentSucceededEventSchema
>;

export const PaymentFailedEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.PAYMENT_FAILED),
  aggregateId: z.uuid(),
  payload: z.object({
    paymentId: z.uuid(),
    orderId: z.uuid(),
    userId: z.uuid(),
    amountMinor: moneyMinor,
    currency,
    provider: z.string().min(1),
    providerPaymentId: z.string().nullable(),
    failureReason: z.string().min(1),
    failedAt: z.iso.datetime(),
  }),
});

export type PaymentFailedEvent = z.infer<typeof PaymentFailedEventSchema>;

export const PaymentRefundedEventSchema = z.object({
  eventType: z.literal(OrderDomainEventTypes.PAYMENT_REFUNDED),
  aggregateId: z.uuid(),
  payload: z.object({
    paymentId: z.uuid(),
    orderId: z.uuid(),
    userId: z.uuid(),
    amountMinor: moneyMinor,
    currency,
    provider: z.string().min(1),
    providerRefundId: z.string().nullable(),
    reason: z.enum(["ADMIN_REFUND", "LATE_PAYMENT"]),
    refundedAt: z.iso.datetime(),
  }),
});

export type PaymentRefundedEvent = z.infer<
  typeof PaymentRefundedEventSchema
>;

export const OrderDomainEventSchema = z.discriminatedUnion("eventType", [
  OrderCreatedEventSchema,
  OrderPaidEventSchema,
  OrderCancelledEventSchema,
  OrderFulfilledEventSchema,
  OrderRefundedEventSchema,
  PaymentSucceededEventSchema,
  PaymentFailedEventSchema,
  PaymentRefundedEventSchema,
]);

export type TOrderDomainEvent = z.infer<typeof OrderDomainEventSchema>;
