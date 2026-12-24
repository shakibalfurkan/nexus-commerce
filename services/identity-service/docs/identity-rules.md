# identity-service: account rules (manual auth)

Replaces the earlier Better Auth rules. Use with `schema.prisma` and `constraints.sql`.

## Where data lives

| Data                                                        | Store                  |
| ----------------------------------------------------------- | ---------------------- |
| Users, addresses, invites, audit, outbox, DLQ               | Postgres (identity_db) |
| Refresh token families, OTPs, rate limits, lockout counters | Redis                  |
| Shops, shop approval or suspension, products, reviews       | catalog-service        |

## Accounts

- One table, `users`, for every account type. No profile tables. `role` decides what an account can do.
- One email = one user. Email is trimmed and lowercased before every read and write.
- `role` is `[CUSTOMER]`, `[CUSTOMER, SELLER]`, `[ADMIN]` or `[SUPER_ADMIN]`. Write SELLER after CUSTOMER.
- One `name` field. Recipient names and phones live on shipping addresses.
- Customer and seller sign-up create the account immediately, with `emailVerifiedAt = null`, and send a verification OTP.
- Unverified users can browse, use the cart and manage addresses.
- Terms: one `termsAcceptedAt`. The sign-up form requires the checkbox for customers and sellers. Admins get it set when they accept the invite.
- Seller sign-up = `[CUSTOMER, SELLER]`.
- Customer "become seller" = the API requires a seller-terms checkbox (Zod), then adds SELLER and writes an AuditLog entry
  (action `user.became_seller`, with the terms flag in `metadata`), in one transaction.
- Admins are created by invite or bootstrap. `termsAcceptedAt` is set at that moment.
- Three frontends / surfaces (ADR 0012):
  - `customer-web` (`apps/customer-web`) — the storefront. Customers use it; sellers can use it too, as customers.
  - `seller-web` (`apps/seller-web`) — the seller dashboard (separate app and origin).
  - `admin-web` (`apps/admin-web`) — the admin dashboard (separate app and origin; never shares an app or bundle with seller).
  Each app proxies `/api/*` from its own origin to the gateway, so cookies are set on that app's origin and each app has its own cookie jar. Auth routes stay split per surface — no customer/seller login merge. `X-Client-Type` is a surface consistency check, never an authorization source. Admins can't sign in on `customer-web` or `seller-web`.
- Shipping addresses belong to a user (`userId`, real foreign key). Admins have none. Limit of 10 per user in the service.

## Email verification

- Required before checkout (order-service) and before creating a shop (catalog-service). Not required to log in.
- The check is not in the token. order-service and catalog-service ask identity-service at that moment, through a signed
  internal endpoint (the existing internal-call HMAC), e.g. `GET /internal/users/:id/status`. It returns
  `emailVerifiedAt`, `suspendedAt` and `deletedAt`, always fresh.
  order-service already needs identity for the shipping address at checkout, so return both in one call.
- If the user isn't verified, reject with 403 `EMAIL_NOT_VERIFIED`.
- After the OTP succeeds, set `emailVerifiedAt`. The client doesn't need to refresh its tokens.
- A successful password reset also sets `emailVerifiedAt` (the user proved they own the mailbox) and revokes all refresh tokens.
  This stops someone who pre-registered another person's email from keeping access.
- Phone is not collected on the account. Each shipping address has its own phone for the courier.

## Suspension, shops and deletion

- Account suspension (`suspendedAt`, `suspensionReason`): admin action on any account. Login and refresh are rejected, all
  refresh tokens are revoked, and the change writes AuditLog and OutboxEvent in one transaction.
  Reinstating clears both fields and emits an event.
- Shop review and suspension (PENDING, ACTIVE, REJECTED, SUSPENDED, with reason and reviewer) is on the Shop in
  catalog-service. An admin can suspend one shop without touching the seller's account.
- Events from identity that catalog-service consumes: `user.suspended`, `user.reinstated`, `user.deleted`, `user.restored`.
  catalog-service hides that user's shops and products on suspended or deleted, and shows them again on the reverse.
- Soft delete sets `deletedAt` and `deletedBy` and revokes all refresh tokens. Refresh and login reject deleted users.
  A deleted account keeps its email, so nobody can register it again. Restore goes through its own OTP flow.
- One shop per seller for now. In catalog, `ownerId` is unique; allowing several shops later means dropping that index.

## Admin invites

- SUPER_ADMIN only, 24h expiry, only the token hash is stored.
- Re-inviting an email: set the old pending invite to REVOKED first, in the same transaction.
- Accepting: reject if a user with that email exists; create the admin and mark the invite CONSUMED in one transaction.

## Housekeeping

- Delete COMPLETED outbox rows older than 7 days on a schedule (free-tier storage).
- Plan a retention period for AuditLog.
- Social login later: make `passwordHash` nullable and add an AuthIdentity table keyed on (provider, providerAccountId).
