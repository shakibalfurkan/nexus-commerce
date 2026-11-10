import { z } from "zod";

/**
 * identity-service produced user domain events.
 */

export const UserDomainEventTypes = {
  USER_REGISTERED: "user.registered",
  SELLER_ROLE_ATTACHED: "user.seller.role.attached",
  USER_DELETED: "user.deleted",
  USER_RESTORED: "user.restored",
} as const;

export type TUserDomainEventType =
  (typeof UserDomainEventTypes)[keyof typeof UserDomainEventTypes];

export const UserRegisteredEventSchema = z.object({
  eventType: z.literal(UserDomainEventTypes.USER_REGISTERED),
  aggregateId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    email: z.email(),
    role: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    createdAt: z.iso.datetime(),
  }),
});

export type UserRegisteredEvent = z.infer<typeof UserRegisteredEventSchema>;

/**
 * An existing account attached the SELLER role (customer → also seller).
 * identity-service adds SELLER to the account's roles in the same transaction
 * (no seller profile row is written), so the seller app can log in against
 * the same identity.
 */
export const SellerRoleAttachedEventSchema = z.object({
  eventType: z.literal(UserDomainEventTypes.SELLER_ROLE_ATTACHED),
  aggregateId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    email: z.email(),
  }),
});

export type SellerRoleAttachedEvent = z.infer<
  typeof SellerRoleAttachedEventSchema
>;

export const UserDeletedEventSchema = z.object({
  eventType: z.literal(UserDomainEventTypes.USER_DELETED),
  aggregateId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    email: z.email(),
    deletedAt: z.iso.datetime(),
    deletedBy: z.enum(["SELF", "ADMIN"]),
  }),
});

export type UserDeletedEvent = z.infer<typeof UserDeletedEventSchema>;

export const UserRestoredEventSchema = z.object({
  eventType: z.literal(UserDomainEventTypes.USER_RESTORED),
  aggregateId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    email: z.email(),
  }),
});

export type UserRestoredEvent = z.infer<typeof UserRestoredEventSchema>;

export const UserDomainEventSchema = z.discriminatedUnion("eventType", [
  UserRegisteredEventSchema,
  SellerRoleAttachedEventSchema,
  UserDeletedEventSchema,
  UserRestoredEventSchema,
]);

export type TUserDomainEvent = z.infer<typeof UserDomainEventSchema>;
