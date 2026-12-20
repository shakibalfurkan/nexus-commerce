# order-service — production plan

Built as the fifth Nexus Commerce service, following `AGENTS.md` and the
approved order/payments/inventory plan. This document records the implemented
contract; decisions that shaped it are listed up front. Payments module
boundary and vendor decisions are also recorded in
`docs/adr/0011-order-service-payments-inventory.md`.

## Approved decisions (2026-12-20)

- **D1 — Checkout creates an order only.** `POST /api/v1/orders/checkout`
  validates identically and writes the order, seller sub-orders, item
  snapshots, a `PENDING` payment row, outbox row and idempotent response in one
  transaction. It never calls Stripe and creates no orphan PaymentIntents.
  `POST /api/v1/orders/:id/pay` creates or resumes the PaymentIntent.
- **D2 — Official Stripe SDK only.** `stripe` drives the
  `PaymentProvider` adapter (`StripePaymentProvider`). No fake runtime adapter
  and no `/pay/simulate` endpoint exist. Unit tests mock the `PaymentProvider`
  interface; Stripe test mode is mandatory everywhere (test keys required at
  boot, live keys rejected).
- **D3 — Reject self-purchase.** Checkout rejects any cart line whose seller id
  equals the buyer with `403 SELF_PURCHASE`.
- **D4 — Never store client secrets.** `/pay` creates/retrieves the intent and
  returns the client secret from a fresh Stripe retrieval; the database stores
  only provider ids/status/timestamps. `Idempotency-Key` is required for
  checkout and admin refund only (`/pay` is naturally idempotent per payment).
- **D5 — Cart is a Redis hash with TTL, no Lua.** `order:cart:<userId>` maps
  product id → quantity (`30` days TTL refreshed on writes). Mutations set an
  exact quantity (never increment) in a single `MULTI` (`HSET` + `EXPIRE`) or
  `HDEL`/`DEL`; no Lua scripts are used.
- **D6 — No separate payments DB schema.** Payment tables live in the `public`
  schema alongside orders/inventory so checkout, payment settlement, stock,
  ledger and outbox writes share one Prisma transaction. The payments module
  boundary is enforced in code (only `PaymentService`/DTOs cross it) and the
  ledger is append-only via database triggers.
- **D7 — Real-Postgres integration suite.** Gated by
  `ORDER_TEST_DATABASE_URL`; covers concurrent checkouts for the last unit and
  ledger UPDATE/DELETE/TRUNCATE trigger rejection (plus amount checks).
- **D8 — Gateway raw webhook pass-through.** `api-gateway` proxies
  `/order-service` before body parsing, only blocks `/api/v1/internal/*`, and
  forwards `Stripe-Signature` + exact raw bytes to
  `/api/v1/payments/webhook`.
- **D9 — Stripe test-card docs.** This plan, the service README and the root
  README document test card `4242 4242 4242 4242` with any future expiry, any
  CVC and any postal code.

## Architecture

```text
customer / seller / admin (via api-gateway /order-service)
        │  JWT (identity access token: id, email, roles, activeRole)
        ▼
order-service (Express 5, port 5002)
  ├── cart module ───────── Redis hash per user
  ├── orders module ─────── Prisma orders/sellerOrders/orderItems/idempotency/outbox
  │      └── calls payments module boundary (PaymentService/DTOs only)
  ├── payments module ───── Stripe PaymentProvider adapter + payment/ledger/webhook tables
  ├── inventory module ──── inventory_items + derived reservations
  └── outbox ────────────── shared @nexus/kafka OutboxPoller + OutboxEvent
        │ signed HMAC internal calls
        ├── identity-service GET  /api/v1/internal/users/:id/status
        └── catalog-service  POST /api/v1/internal/products/batch
```

- Only `api-gateway` is public. Internal identity/catalog endpoints are
  HMAC-signed over method + path + timestamp + body; clients use retry with
  backoff and a circuit breaker, and fail closed (`503`) if upstream is down,
  returns malformed/extra/missing catalog ids, or returns another user's status.
- No cross-service database access: checkout resolves fresh account state and
  product/shop snapshots over HTTP.
- `src/config` holds env-derived plain settings; `src/lib` holds live clients
  (Prisma, Redis, Kafka, Stripe, signed clients).

## Data model (PostgreSQL `order_db`, `public` schema)

- `orders` — `id`, unique `orderNumber` (`NX-YYYYMMDD-XXXXXXXX`), `userId`,
  `customerEmail`, status (`PENDING_PAYMENT | PAID | COMPLETED | CANCELLED |
  REFUNDED`), currency, subtotal/shipping/total minor units, shipping-address
  JSON snapshot, `cancelReason`, `expiresAt`, lifecycle timestamps.
- `seller_orders` — one row per seller/shop within an order; status
  (`PENDING_PAYMENT | PAID | PROCESSING | SHIPPED | DELIVERED | CANCELLED |
  REFUNDED`), subtotal, seller/shop ids.
- `order_items` — immutable product snapshot per line (`productId`, `shopId`,
  `sellerId`, title, slug, firstImage, unit price, currency, quantity, line
  total); indexed by product for derived reservations/items.
- `inventory_items` — `productId` PK, `sellerId`, `stockOnHand`, `version`.
  Physical stock; reservations are derived, never stored.
- `payments` — one per order (`orderId` unique), `userId`, amount/currency,
  status (`PENDING | SUCCEEDED | CANCELLED | REFUNDED`), provider,
  `providerPaymentId` unique nullable, failure fields, `providerRefundId`,
  succeeded/refunded timestamps. No client secret/card fields.
- `payment_ledger_entries` — append-only `CHARGE` / `REFUND` rows with positive
  amount, currency, optional provider reference and unique `idempotencyKey`.
- `idempotency_keys` — unique `(userId, scope, keyHash)` with request hash,
  status code and stored response envelope; scopes `CHECKOUT` / `ADMIN_REFUND`.
- `webhook_events` — unique `(provider, eventId)` dedupe recorded in the same
  transaction as the processed state change (or as an explicit ignore).
- `outbox_events` — shared poller shape (envelope `{eventType, aggregateId,
  payload}`, traceparent, retry/status fields).

Integrity constraints in `prisma/constraints.sql` (applied after migration):
order amount/total equation, currency format, `expiresAt > createdAt`;
seller-order subtotal > 0; item math/quantity/currency; inventory stock/version
>= 0; payment/ledger positive amount and currency; PL/pgSQL triggers reject
UPDATE/DELETE/TRUNCATE on `payment_ledger_entries`.

## Validation and state rules

### Checkout

Route validation order:
1. Authenticate JWT (`tokenType === "access"`), active role `CUSTOMER`;
   `Idempotency-Key` required and Zod-validated; body must be empty/`{}` strict.
2. Replay existing `(userId, CHECKOUT, sha256(key))` record if present: same
   request hash returns the stored status/body; different hash returns
   `409 IDEMPOTENCY_KEY_REUSED`.
3. Call identity internal status; require account exists, `emailVerifiedAt`
   set, not suspended, not deleted, and a default `shippingAddress`. Use the
   verified JWT email (`customerEmail`) after `z.email()` validation.
4. Read cart; reject empty cart; resolve fresh catalog snapshots through cart
   and require every line available (`product.status === ACTIVE`,
   `shopStatus === ACTIVE`, `!shopAccountHidden`, product exists), reject
   `sellerId === userId` with `403 SELF_PURCHASE`, enforce single supported
   currency and total > 0.
5. Sort product ids and `SELECT ... FOR UPDATE` inventory rows in that order.
   Compute derived active reservations (`order_items` joined to orders with
   status `PENDING_PAYMENT` and `expiresAt > now`). Require
   `stockOnHand - reserved >= quantity` for every line; otherwise `409
   INSUFFICIENT_STOCK`.
6. Insert order (with shipping snapshot), seller sub-orders grouped by
   `(sellerId, shopId)`, item snapshots, `PENDING` payment row, idempotency
   response, and validated `order.created` outbox row in one transaction.
   Post-commit clear the cart and call `triggerOutbox()`.

Concurrent duplicates with the same key converge via unique-key violation
handling or a re-check after losing the inventory race (including the
empty-cart window) and replay the stored 201 envelope.

### Reservations, stock and expiry

- A unit is reserved only by an unexpired `PENDING_PAYMENT` order; expiry
  immediately frees capacity even before lazy cancellation runs.
- Stock decrements on successful payment settlement, not at checkout. Failed
  payment attempts leave the reservation in place until the payment window ends.
- Overdue pending orders are lazily cancelled when the customer lists/gets
  orders or attempts to pay: order and pending payment become `CANCELLED`, along
  with sub-orders, plus `order.cancelled` outbox row. Customer cancel is allowed
  only while `PENDING_PAYMENT`.
- Seller inventory reads compute reserved/available live; cursor listing uses
  `(createdAt, productId)`. Missing inventory row returns a synthesized
  zero-stock DTO after catalog ownership verification. `PUT` locks/creates the
  row, rejects `stockOnHand < reserved` with `409 STOCK_BELOW_RESERVED`, and
  updates absolute stock/version.
- Missing or foreign catalog product on seller inventory fails with `404`
  (ownership verified against catalog snapshot, no cross-seller id probing).

### Payments and `/pay`

- `POST /orders/:id/pay` requires owned `PENDING_PAYMENT` order (expired orders
  are lazily cancelled with `409 ORDER_EXPIRED`). It resumes an existing
  provider intent or creates one if none/canceled.
- Stripe idempotency keys: `pay-intent:<paymentId>:initial` for first creation
  and `pay-intent:<paymentId>:replace:<previousProviderPaymentId>` when replacing
  a canceled intent. A compare-and-set updates a `PENDING`/`CANCELLED` payment
  row to the new provider id; concurrent calls converge on the persisted intent.
- After create or retrieve, the service validates Stripe's returned id, amount
  and currency against the payment row, returns the `clientSecret` in the
  response DTO, and never stores it. Provider errors map to `503
  PAYMENT_PROVIDER_UNAVAILABLE` without leaking Stripe messages.

### Webhook processing

`POST /api/v1/payments/webhook` is mounted before `express.json` with
`express.raw({ type: () => true })`, so `Stripe-Signature` is verified over the
exact bytes by the official SDK. Missing payload/signature or invalid signature
returns `400`; no state changes occur. Rate limiting is per-IP and fails open.

- **`payment_intent.succeeded`**:
  - Normal path: lock order then payment, validate amount/currency and current
    provider id, dedupe event, lock inventory rows sorted and decrement stock,
    mark order `PAID`, seller sub-orders `PAID`, payment `SUCCEEDED`, append
    `CHARGE` ledger row (`order:charge:<paymentId>`), emit `order.paid` and
    `payment.succeeded` atomically, then trigger outbox.
  - Late path (order `CANCELLED`, or `PENDING_PAYMENT` with `expiresAt <= now`):
    refund at Stripe outside the transaction with deterministic key
    `order:refund:late:<paymentId>` and metadata reason `LATE_PAYMENT`; then in
    one transaction record dedupe, append `CHARGE` + `REFUND` rows, mark
    order/payment `REFUNDED` and sub-orders `CANCELLED`, emit `order.refunded`
    and `payment.refunded` with `LATE_PAYMENT`. Stock is untouched.
  - Already succeeded/refunded or expired duplicates are acknowledged idempotently
    (recorded in `webhook_events`).
- **`payment_intent.payment_failed`**: validates payment match, records the
  event, keeps payment `PENDING`, stores truncated `failureReason` (decline
  code/code/type fallback) and `failedAt`, emits `payment.failed`.
- **`payment_intent.canceled`**: when the event matches the current provider
  intent id and payment is `PENDING`, marks payment `CANCELLED`; no ledger or
  order-status change. Other intents are ignored/recorded.
- **Unrecognized events**: verified, recorded in `webhook_events` and
  acknowledged `200` with outcome.
- Duplicate/replayed/concurrent deliveries are deduped by `(provider, eventId)`
  in the final processing transaction; unknown intents are recorded/acknowledged
  so Stripe does not retry forever.

### Fulfillment and admin refunds

- Seller reads exclude `PENDING_PAYMENT` and are scoped to the seller from the
  JWT. Seller status updates only target owned sub-orders; the parent order must
  be `PAID`. Allowed transitions: `PAID → PROCESSING | SHIPPED`,
  `PROCESSING → SHIPPED`, `SHIPPED → DELIVERED`. When a sub-order becomes
  `DELIVERED` and none remain undelivered, order becomes `COMPLETED` and emits
  `order.fulfilled` in the same transaction.
- Admin list/get can inspect any order, including payment provider ids and
  ledger entries (never secrets). Admin refund:
  1. Requires `ADMIN`/`SUPER_ADMIN`, `Idempotency-Key`; replays stored envelope
     or conflicts on request hash mismatch.
  2. Requires order `PAID`/`COMPLETED` and payment `SUCCEEDED` with provider id.
  3. Calls Stripe refund outside the transaction with deterministic key
     `order:refund:admin:<paymentId>` and metadata
     `{ orderId, paymentId, reason: "ADMIN_REFUND" }`.
  4. Transaction locks order then payment (re-checks state), restocks only items
     in seller sub-orders whose status is not `SHIPPED`/`DELIVERED` (locking
     inventory rows sorted), marks payment `REFUNDED`, order `REFUNDED`, all
     sub-orders `REFUNDED`, appends `REFUND` ledger row, stores admin
     idempotency record, emits `order.refunded` and `payment.refunded`
     (`ADMIN_REFUND`), and triggers outbox after commit.
  5. Concurrent/replayed requests recover through the stored idempotency record
     after provider idempotency and DB lock checks. Only full refunds are
     supported; shipped/delivered items are not restocked.

## Events (`@nexus/event-contracts`)

All payloads are Zod-validated at the outbox write boundary and travel in the
shared `{ eventType, aggregateId, payload }` envelope on `domain-events` via the
shared outbox engine (startup drain + post-commit trigger + 20-minute fallback
sweep):

| Event | Aggregate id | Key payload highlights |
| --- | --- | --- |
| `order.created` | order id | order number, buyer, email, totals, shipping snapshot, expiry, seller orders + item snapshots |
| `order.paid` | order id | payment id, totals, paidAt |
| `order.cancelled` | order id | reason (`CUSTOMER_CANCELLED` / `PAYMENT_EXPIRED`), cancelledAt |
| `order.fulfilled` | order id | completedAt |
| `order.refunded` | order id | payment id, amount, reason (`ADMIN_REFUND` / `LATE_PAYMENT`), refundedAt |
| `payment.succeeded` | payment id | order id/number, amount, provider + provider payment id, succeededAt |
| `payment.failed` | payment id | amount, provider payment id, failureReason, failedAt |
| `payment.refunded` | payment id | order id, amount, provider refund id, reason, refundedAt |

## Testing

- Unit (`pnpm --filter order-service test`, no live infra): cart exact-quantity
  semantics/no Lua/TTL, checkout validation and self-purchase/idempotency,
  JWT/role middleware, idempotency-key middleware, Stripe adapter
  create/retrieve/cancel/refund idempotency keys and webhook signature
  verification (official SDK test header), app wiring proving raw webhook
  parsing before JSON, rate limiter fail-open, inventory ownership/reservation
  guard, payment service intent replacement/client-secret handling, webhook
  state transitions/late refund/duplicate handling, and admin refund
  restock/fulfillment transitions.
- Integration (`ORDER_TEST_DATABASE_URL=... pnpm --filter order-service
  test:integration`, auto-skipped without the env var): applies baseline
  migration + constraints to a disposable Postgres, proves exactly one of two
  concurrent last-unit checkouts commits (other `409 INSUFFICIENT_STOCK`), and
  proves ledger UPDATE/DELETE/TRUNCATE are rejected by triggers plus CHECK
  constraints.
- Gateway test (`pnpm --filter api-gateway test`) starts the real proxy registry
  against a fake upstream and proves `/order-service/api/v1/payments/webhook`
  reaches upstream with byte-identical raw body and signature header, while
  `/order-service/api/v1/internal/...` is blocked with `404` and never proxied.

## Deviations / notes from the build

- Prisma generates its client into `src/generated/prisma` (gitignored) and the
  `order-service` Dockerfile copies `prisma/` before `pnpm install` because its
  `postinstall` runs `prisma generate`.
- Database constraints live in `prisma/constraints.sql` and are applied by
  `pnpm --filter order-service db:constraints` after `prisma migrate deploy`
  (kept idempotent for re-runs).
- No Kafka consumer exists in v1; all eight events are produced only. Kafka
  publishing is optional locally (rows accumulate) and required in production.
- Cart max-50-line enforcement is a non-atomic count check to avoid Lua, as
  approved; concurrent adds could briefly exceed it by one. Quantity mutations
  themselves are exact and idempotent.
