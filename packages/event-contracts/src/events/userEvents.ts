import { z } from "zod";

/**
 * identity-service produced user domain events.
 */

export const UserDomainEventTypes = {
  USER_REGISTERED: "user.registered",
  SELLER_ROLE_ATTACHED: "user.seller.role.attached",
  USER_SUSPENDED: "user.suspended",
  USER_REINSTATED: "user.reinstated",
  USER_DELETED: "user.deleted",
  USER_RESTORED: "user.restored",
} as const;

export type TUserDomainEventType =
  (typeof UserDomainEventTypes)[keyof typeof UserDomainEventTypes];

const userRoleSchema = z.enum([
  "SUPER_ADMIN",
  "ADMIN",
  "SELLER",
  "CUSTOMER",
]);

export const UserRegisteredEventSchema = z.object({
  eventType: z.literal(UserDomainEventTypes.USER_REGISTERED),
  aggregateId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    email: z.email(),
    name: z.string().min(1),
    roles: z.array(userRoleSchema).min(1),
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

export const UserSuspendedEventSchema = z.object({
  eventType: z.literal(UserDomainEventTypes.USER_SUSPENDED),
  aggregateId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    email: z.email(),
    suspendedAt: z.iso.datetime(),
    suspensionReason: z.string().nullable(),
  }),
});

export type UserSuspendedEvent = z.infer<typeof UserSuspendedEventSchema>;

export const UserReinstatedEventSchema = z.object({
  eventType: z.literal(UserDomainEventTypes.USER_REINSTATED),
  aggregateId: z.uuid(),
  payload: z.object({
    userId: z.uuid(),
    email: z.email(),
  }),
});

export type UserReinstatedEvent = z.infer<typeof UserReinstatedEventSchema>;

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
  UserSuspendedEventSchema,
  UserReinstatedEventSchema,
  UserDeletedEventSchema,
  UserRestoredEventSchema,
]);

export type TUserDomainEvent = z.infer<typeof UserDomainEventSchema>;
