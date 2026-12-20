import { z } from "zod";

/**
 * catalog-service produced catalog domain events.
 *
 * Entity ids are Mongo ObjectIds (24-hex); owner/seller ids are identity
 * UUIDs. Money is always integer minor units + ISO currency. `version` is a
 * per-aggregate monotonic counter managed by catalog-service: consumers must
 * ignore events whose version is <= the last applied version for that id.
 */

export const CatalogDomainEventTypes = {
  PRODUCT_CREATED: "product.created",
  PRODUCT_UPDATED: "product.updated",
  PRODUCT_ARCHIVED: "product.archived",
  SHOP_CREATED: "shop.created",
  SHOP_UPDATED: "shop.updated",
} as const;

export type TCatalogDomainEventType =
  (typeof CatalogDomainEventTypes)[keyof typeof CatalogDomainEventTypes];

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const money = {
  priceAmountMinor: z.number().int().nonnegative(),
  priceCurrency: z.string().regex(/^[A-Z]{3}$/),
};

export const ProductCreatedEventSchema = z.object({
  eventType: z.literal(CatalogDomainEventTypes.PRODUCT_CREATED),
  aggregateId: objectId,
  payload: z.object({
    productId: objectId,
    shopId: objectId,
    sellerId: z.uuid(),
    categoryId: objectId,
    title: z.string(),
    slug: z.string(),
    ...money,
    firstImage: z.string().nullable(),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]),
    ratingAvg: z.number().nonnegative(),
    ratingCount: z.number().int().nonnegative(),
    version: z.number().int().positive(),
  }),
});

export type ProductCreatedEvent = z.infer<typeof ProductCreatedEventSchema>;

export const ProductUpdatedEventSchema = z.object({
  eventType: z.literal(CatalogDomainEventTypes.PRODUCT_UPDATED),
  aggregateId: objectId,
  payload: ProductCreatedEventSchema.shape.payload,
});

export type ProductUpdatedEvent = z.infer<typeof ProductUpdatedEventSchema>;

export const ProductArchivedEventSchema = z.object({
  eventType: z.literal(CatalogDomainEventTypes.PRODUCT_ARCHIVED),
  aggregateId: objectId,
  payload: ProductCreatedEventSchema.shape.payload.extend({
    status: z.literal("ARCHIVED"),
  }),
});

export type ProductArchivedEvent = z.infer<typeof ProductArchivedEventSchema>;

export const ShopCreatedEventSchema = z.object({
  eventType: z.literal(CatalogDomainEventTypes.SHOP_CREATED),
  aggregateId: objectId,
  payload: z.object({
    shopId: objectId,
    ownerId: z.uuid(),
    name: z.string(),
    slug: z.string(),
    status: z.enum(["PENDING", "ACTIVE", "REJECTED", "SUSPENDED"]),
    ratingAvg: z.number().nonnegative(),
    ratingCount: z.number().int().nonnegative(),
    version: z.number().int().positive(),
  }),
});

export type ShopCreatedEvent = z.infer<typeof ShopCreatedEventSchema>;

export const ShopUpdatedEventSchema = z.object({
  eventType: z.literal(CatalogDomainEventTypes.SHOP_UPDATED),
  aggregateId: objectId,
  payload: ShopCreatedEventSchema.shape.payload,
});

export type ShopUpdatedEvent = z.infer<typeof ShopUpdatedEventSchema>;

export const CatalogDomainEventSchema = z.discriminatedUnion("eventType", [
  ProductCreatedEventSchema,
  ProductUpdatedEventSchema,
  ProductArchivedEventSchema,
  ShopCreatedEventSchema,
  ShopUpdatedEventSchema,
]);

export type TCatalogDomainEvent = z.infer<typeof CatalogDomainEventSchema>;
