# Context — Step 1 Audit: Merge auth-service and user-service into identity-service

## Audit Summary
- `auth-service` owns credentials, sessions/refresh tokens, password reset, OTP registration, admin invites, audit log, outbox, idempotency records, and role-sync consumption. It replicates a subset of user state (`isActive/isBlocked/isDeleted/...`) via events and provisions profiles in user-service over signed internal HTTP.
- `user-service` owns profiles (customer/seller/admin), user state, deletion/restore, outbox, DLQ consumer, cache.
- No tests exist in either service (`test` script is a no-op).

## Cross-Service Flows
1. **Registration:** Auth creates `Credential` + OTP. On verify, Auth calls User-service (HMAC) to provision profile (`/customers/profile`, `/sellers/profile`, `/admins/profile`). User-service emits `USER_REGISTERED` → Notification sends welcome email. Auth also emits `SELLER_PROFILE_REQUESTED` / `CUSTOMER_PROFILE_REQUESTED` (dead events — no consumers found anywhere).
2. **Login:** Auth checks `Credential`. Auth has replicated `isActive/isDeleted/etc.` from User via `USER_DELETED`/`USER_RESTORED` events. (Bug source: if event fails, deleted user can log in).
3. **Delete/Restore:** User-service soft-deletes `User`, emits `USER_DELETED`. Auth consumes it, marks `Credential` deleted, revokes tokens. Restore emits `USER_RESTORED`, Auth marks restored.
4. **Profile updates:** User-service `becomeSeller` emits `SELLER_PROFILE_ATTACHED`. Auth consumes, adds `SELLER` role to `Credential`.
5. **Admin invites:** Auth creates invite, emits `ADMIN_INVITE_CREATED` → Notification sends email with link. User-service provisions admin profile on accept.

## Duplicates to Merge
- Two `OutboxEvent` tables, two Prisma clients, two Redis clients, two event buses, two outbox pollers.
- Duplicated error handlers and middleware (`globalErrorHandler`, `notFound`, `requestId`, `sanitize`, `validateRequest`, `auth`).
- Duplicated enums (`UserRoles`, `DeletionType`, `OutboxStatus`).
- Duplicated `AuditLog`, `IdempotencyRecord` models.

## External References
- **api-gateway:** Routes `/auth-service` and `/user-service` to respective services. `internalOnly.ts` blocks `/customers/profile`, `/sellers/profile`, `/admins/profile`, `/admins/super-admin-profile` under `/user-service`.
- **notification-service:** Consumes `EMAIL_VERIFICATION_OTP_SENT`, `PASSWORD_RESET_REQUESTED`, `ACCOUNT_RESTORE_REQUESTED`, `USER_REGISTERED`, `ADMIN_INVITE_CREATED`.
- **packages/event-contracts:** `authEvents.ts`, `userEvents.ts`. `seller.profile.requested` and `customer.profile.requested` defined but have no consumers.
- **packages/kafka:** Outbox poller tests reference event types.
- **ADR 0002:** Role-specific auth split.
- **README, AGENTS.md:** Mention auth-service and user-service.

## Data
- `auth_db` and `user_db` exist on Aiven Postgres. Dev data only. No production data to preserve.

## Decisions & Recommendations
1. **Base service to rename:** `auth-service` → `identity-service`. Keep history. Rationale: auth-service already owns the auth flows, HMAC middleware, and is the entrypoint for login.
2. **Data model:** Keep two Prisma models in one schema: `Credential` (email, password hash, lockout, security fields) and `User` (profile, roles, state), linked 1:1 by id and written together in ONE transaction. Rationale: matches TODO suggestion; clean separation of auth vs profile concerns; single transaction eliminates sync bugs.
3. **Existing data:** Fresh `identity_db` with single baseline migration. Discard old dev data. Rationale: project not deployed; no data worth keeping.
4. **Single source of truth for deletion state:** Only in `User` table (`isDeleted`, `deletedAt`, `deletedBy`). Remove replicated fields from `Credential`. Rationale: eliminates duplicate state; auth checks User directly in same DB.

## Profile-Sync Events to Remove
- `seller.profile.requested` / `customer.profile.requested` (AuthDomainEventTypes): no consumers found anywhere except event-contracts definition and kafka tests.
- `seller.profile.created` / `customer.profile.created`: these event names don't exist in codebase (grep found no references). Only `SELLER_PROFILE_ATTACHED` exists as a sync event (auth consumes it to add SELLER role). After merge, `becomeSeller` directly updates the User's roles in the same transaction — no event needed.
- Safe to remove all sync events.

## Stashed Files (paused-delete-restore-and-shop-wip)
- `TODO.md`, `context.md` (old)
- `packages/event-contracts/src/events/shopEvents.ts` (new), `packages/event-contracts/src/index.ts` (modified)
- `services/api-gateway/.env.example`, `src/config/index.ts`, `src/middlewares/proxy.ts` (shop-service proxy)
- `services/notification-service/src/events/domainEventSchemas.ts`
- `services/user-service/prisma/migrations/20261029085720_drop_customer_stats/` (new)
- `services/user-service/prisma/schema.prisma` (customer stats drop)

These belong to paused task / old shop-service plan. Will not be reapplied onto identity-service. User will decide recovery later.

## Waiting for user confirmation before Step 2.