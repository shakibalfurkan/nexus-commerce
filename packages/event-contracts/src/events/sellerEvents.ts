import { z } from "zod";

/**
 * Seller lifecycle events — CONTRACT FIRST, no producer yet.
 *
 * identity-service does not emit these today (seller registration attaches
 * the SELLER role immediately). catalog-service ships a dormant handler
 * against this contract: `seller.approved` activates the seller's shop,
 * `seller.suspended` hides it, `seller.reinstated` reactivates it.
 * `version` must be a per-seller monotonic counter assigned by the producer
 * so consumers can ignore stale/out-of-order deliveries.
 */

export const SellerDomainEventTypes = {
  SELLER_APPROVED: "seller.approved",
  SELLER_SUSPENDED: "seller.suspended",
  SELLER_REINSTATED: "seller.reinstated",
} as const;

export type TSellerDomainEventType =
  (typeof SellerDomainEventTypes)[keyof typeof SellerDomainEventTypes];

const sellerPayload = z.object({
  sellerId: z.uuid(),
  version: z.number().int().positive(),
  occurredAt: z.iso.datetime(),
});

export const SellerApprovedEventSchema = z.object({
  eventType: z.literal(SellerDomainEventTypes.SELLER_APPROVED),
  aggregateId: z.uuid(),
  payload: sellerPayload,
});

export type SellerApprovedEvent = z.infer<typeof SellerApprovedEventSchema>;

export const SellerSuspendedEventSchema = z.object({
  eventType: z.literal(SellerDomainEventTypes.SELLER_SUSPENDED),
  aggregateId: z.uuid(),
  payload: sellerPayload,
});

export type SellerSuspendedEvent = z.infer<
  typeof SellerSuspendedEventSchema
>;

export const SellerReinstatedEventSchema = z.object({
  eventType: z.literal(SellerDomainEventTypes.SELLER_REINSTATED),
  aggregateId: z.uuid(),
  payload: sellerPayload,
});

export type SellerReinstatedEvent = z.infer<
  typeof SellerReinstatedEventSchema
>;

export const SellerDomainEventSchema = z.discriminatedUnion("eventType", [
  SellerApprovedEventSchema,
  SellerSuspendedEventSchema,
  SellerReinstatedEventSchema,
]);

export type TSellerDomainEvent = z.infer<typeof SellerDomainEventSchema>;
