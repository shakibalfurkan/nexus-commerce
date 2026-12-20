import { z } from "zod";

const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PAID",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
] as const;

const SELLER_ORDER_STATUSES = [
  "PAID",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
] as const;

const SELLER_FULFILLMENT_STATUSES = [
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
] as const;

const limitField = z.coerce
  .number()
  .int()
  .min(1)
  .default(20)
  .transform((value) => Math.min(value, 50));

const orderIdParams = z.object({ id: z.uuid() });
const sellerOrderIdParams = z.object({ id: z.uuid() });

export const OrderValidation = {
  checkoutSchema: z.object({
    body: z.object({}).strict().optional(),
  }),

  orderIdParamsSchema: z.object({ params: orderIdParams }),

  customerListQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: limitField,
      status: z.enum(ORDER_STATUSES).optional(),
    }),
  }),

  adminListQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: limitField,
      status: z.enum(ORDER_STATUSES).optional(),
      userId: z.uuid().optional(),
    }),
  }),

  adminRefundSchema: z.object({
    params: orderIdParams,
    body: z
      .object({
        reason: z.string().trim().min(1).max(500).optional(),
      })
      .strict()
      .optional(),
  }),

  sellerOrderListQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: limitField,
      status: z.enum(SELLER_ORDER_STATUSES).optional(),
    }),
  }),

  sellerOrderIdParamsSchema: z.object({ params: sellerOrderIdParams }),

  sellerOrderStatusSchema: z.object({
    params: sellerOrderIdParams,
    body: z
      .object({
        status: z.enum(SELLER_FULFILLMENT_STATUSES),
      })
      .strict(),
  }),
};

export type OrderStatusFilter = (typeof ORDER_STATUSES)[number];
export type SellerOrderStatusFilter = (typeof SELLER_ORDER_STATUSES)[number];
export type SellerFulfillmentStatus =
  (typeof SELLER_FULFILLMENT_STATUSES)[number];
