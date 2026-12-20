# order-service

Cart, orders, seller sub-orders, inventory, payments and an append-only payment
ledger for Nexus Commerce. PostgreSQL `order_db` via Prisma; Redis for the cart
hash and rate limits; Stripe (test mode only) through an official-SDK adapter;
domain events over Kafka via the shared transactional outbox.

Full contract: [`docs/plans/order-service.md`](../../docs/plans/order-service.md);
decisions: [`docs/adr/0011-order-service-payments-inventory.md`](../../docs/adr/0011-order-service-payments-inventory.md).

## Responsibilities

- **Cart** — one Redis hash per customer (`order:cart:<userId>`, 30-day TTL)
  mapping product id → exact quantity. No Lua and no read-modify-write
  increments: `POST /cart/items` sets the quantity, `PATCH` updates it, and a
  cart holds at most 50 distinct products. Product titles, prices, shop/seller
  state and availability are resolved fresh from catalog-service on every read.
- **Checkout** — validates the signed-in customer against identity-service
  (verified, not suspended/deleted, default shipping address), re-validates the
  cart against catalog snapshots, rejects buying your own products
  (`403 SELF_PURCHASE`), enforces one currency and a positive total, then in one
  transaction locks inventory rows in sorted order, checks derived reservations,
  writes the order, per-seller `seller_order` rows, item snapshots, a `PENDING`
  payment row, the idempotent response and `order.created` outbox row. Checkout
  makes **no** Stripe call and clears the cart after commit.
- **Inventory** — `stock_on_hand` per product. A unit is reserved only while it
  belongs to an unexpired `PENDING_PAYMENT` order; there is no stored
  reservation counter. Stock is decremented when payment succeeds and incremented
  when an admin refund includes unshipped seller sub-orders. Sellers set
  absolute stock through `PUT /sellers/inventory/:productId`; lowering below
  active reservations is rejected with `409 STOCK_BELOW_RESERVED`.
- **Orders / fulfillment** — customer list/get/cancel/pay, seller order
  list/get/status transitions (`PAID → PROCESSING → SHIPPED → DELIVERED`, with
  `PAID → SHIPPED` allowed), and admin list/get/refund. Seller reads exclude
  `PENDING_PAYMENT` sub-orders. When every seller sub-order of a paid order is
  `DELIVERED`, the order becomes `COMPLETED` and emits `order.fulfilled`.
- **Payments** — isolated module (`src/modules/payments/`). The rest of the
  service calls only `PaymentService`/DTOs; Stripe SDK types and payment
  repositories stay inside the module. All tables live in PostgreSQL `public` so
  order + payment + stock + ledger + outbox writes share one transaction.

## Stripe test mode and test card

The service runs Stripe in **test mode in every environment, including
production**. Boot fails unless `STRIPE_SECRET_KEY` starts with `sk_test_` or
`rk_test_`; live keys are rejected.

- Use **card number `4242 4242 4242 4242`**, **any future expiry date**, **any
  3-digit CVC**, and **any postal code** for a successful test payment.
- PaymentIntent creation happens only on `POST /api/v1/orders/:id/pay`
  (idempotent per payment/attempt through Stripe idempotency keys). Checkout
  never calls Stripe.
- The PaymentIntent `client_secret` is returned to the caller after retrieval
  from Stripe and is **never stored** in `order_db`. No raw card data touches
  this service.
- Webhooks are verified against the exact raw request bytes with
  `Stripe-Signature` before any JSON parsing. Stripe event ids are deduplicated
  in `webhook_events` inside the state-change transaction.
- If a charge succeeds after the order was cancelled or its payment window
  expired, the service refunds it at Stripe with a deterministic idempotency
  key, records `CHARGE` + `REFUND` ledger rows, marks order/payment `REFUNDED`,
  and emits `order.refunded` + `payment.refunded` with reason `LATE_PAYMENT`.
  Stock is never decremented for a late payment.
- Failed attempts keep the payment `PENDING` and record `failureReason` /
  `failedAt`; they emit `payment.failed`. A canceled intent can be replaced by
  the next `/pay` call using a new Stripe idempotency key derived from the old
  intent id.
- Admin refunds are full refunds only, require `Idempotency-Key`, call Stripe
  outside the DB transaction with key `order:refund:admin:<paymentId>`, and
  restock only seller sub-orders that have not shipped (not `SHIPPED` or
  `DELIVERED`).

Local webhook forwarding through the gateway:

```bash
stripe listen --forward-to localhost:8080/order-service/api/v1/payments/webhook
# put the printed whsec_... value in STRIPE_WEBHOOK_SECRET
```

## Payments, ledger and immutability

- Money is stored as integer minor units with an explicit uppercase ISO 4217
  currency (`supported_currencies` is configured by `SUPPORTED_CURRENCIES`).
- Payment statuses: `PENDING | SUCCEEDED | CANCELLED | REFUNDED`.
- The immutable ledger has `CHARGE` and `REFUND` entries with positive amounts,
  unique `idempotencyKey`, and provider references. UPDATE/DELETE/TRUNCATE are
  rejected by database triggers in `prisma/constraints.sql`, not merely by code
  conventions.
- Additional database CHECK constraints validate order totals/currency/expiry,
  seller-order subtotals, item math/currency, and inventory stock/version.

## API

All routes are under `/api/v1` behind the gateway's `/order-service` proxy.
Authentication is the identity-service access JWT (cookie or `Bearer`); role
checks use the token's active role. Request/response bodies are validated with
Zod. Checkout and admin refund require an `Idempotency-Key` header; `/pay` does
not. Ownership is enforced server-side (`/me`-style user id from the JWT only).

| Method | Path                                  | Role                  | Notes                                                                 |
| ------ | ------------------------------------- | --------------------- | --------------------------------------------------------------------- |
| GET    | `/cart`                               | CUSTOMER              | Cart with fresh catalog snapshot fields                               |
| POST   | `/cart/items`                         | CUSTOMER              | Body `{ productId, quantity }`; sets exact quantity (idempotent write) |
| PATCH  | `/cart/items/:productId`              | CUSTOMER              | Body `{ quantity }`                                                   |
| DELETE | `/cart/items/:productId`              | CUSTOMER              | Remove a line                                                         |
| DELETE | `/cart`                               | CUSTOMER              | Clear the cart                                                        |
| POST   | `/orders/checkout`                    | CUSTOMER              | `Idempotency-Key` required; creates order + pending payment only      |
| GET    | `/orders`                             | CUSTOMER              | Cursor pagination, optional `status`                                  |
| GET    | `/orders/:id`                         | CUSTOMER              | Own order only; lazily expires overdue pending orders                 |
| POST   | `/orders/:id/pay`                     | CUSTOMER              | Creates/resumes the Stripe PaymentIntent and returns `clientSecret`   |
| POST   | `/orders/:id/cancel`                  | CUSTOMER              | Pending-payment orders only                                           |
| GET    | `/sellers/inventory`                  | SELLER                | Cursor pagination; includes derived `reserved`/`available`            |
| GET    | `/sellers/inventory/:productId`       | SELLER                | Synthesizes a zero-stock DTO if no inventory row exists              |
| PUT    | `/sellers/inventory/:productId`       | SELLER                | Body `{ stockOnHand }`; rejects below active reservations             |
| GET    | `/sellers/orders`                     | SELLER                | Excludes `PENDING_PAYMENT`; cursor pagination + `status` filter       |
| GET    | `/sellers/orders/:id`                 | SELLER                | Ownership enforced against catalog snapshot                           |
| PATCH  | `/sellers/orders/:id/status`          | SELLER                | Body `{ status: PROCESSING \| SHIPPED \| DELIVERED }`                |
| GET    | `/admins/orders`                      | ADMIN / SUPER_ADMIN   | Cursor pagination; filter by `status`, `userId`                       |
| GET    | `/admins/orders/:id`                  | ADMIN / SUPER_ADMIN   | Includes payment provider ids and ledger entries                      |
| POST   | `/admins/orders/:id/refund`           | ADMIN / SUPER_ADMIN   | `Idempotency-Key` required; full refund + conditional restock         |
| POST   | `/payments/webhook`                   | Stripe (raw body)     | Signature-verified Stripe webhook mounted before JSON body parsing    |

`GET /health` is intentionally database-free so probes never wake Neon compute.

## Order lifecycle

- Order: `PENDING_PAYMENT → PAID → COMPLETED`; `PENDING_PAYMENT → CANCELLED`
  (customer cancel or lazy payment-window expiry); `PAID | COMPLETED → REFUNDED`
  (admin); a late charge on a cancelled/expired order → `REFUNDED`.
- Seller sub-order: `PENDING_PAYMENT → PAID → PROCESSING → SHIPPED → DELIVERED`,
  `PAID → SHIPPED` allowed, `PENDING_PAYMENT → CANCELLED`, admin refund marks
  sub-orders `REFUNDED`.
- Payment: `PENDING → SUCCEEDED → REFUNDED`, `PENDING → CANCELLED`, and a late
  charge on a cancelled/expired order → `REFUNDED`.

## Events

Transactional outbox writers validate every payload against
`@nexus/event-contracts` and insert in the same `tx` as the business write;
`triggerOutbox()` runs only after commit. Published event types:
`order.created`, `order.paid`, `order.cancelled`, `order.fulfilled`,
`order.refunded`, `payment.succeeded`, `payment.failed`, `payment.refunded`.
Order events use the order id as `aggregateId`; payment events use the payment
id.

## Security and resilience

- Zod validation at every HTTP and Kafka/outbox boundary.
- Internal calls to identity-service (`GET /api/v1/internal/users/:id/status`)
  and catalog-service (`POST /api/v1/internal/products/batch`) are HMAC-signed
  over method + path + timestamp + body with a short timestamp window, use
  retries + circuit breakers, and fail closed (503) when upstream is unavailable
  or returns malformed/extra/missing ids.
- Stripe webhook signature verification uses `timingSafeEqual` inside the
  official SDK over the raw Buffer before JSON parsing; Stripe SDK network
  retries are bounded and every mutating call carries a stable idempotency key.
- Cart reads/writes fail closed (503) without Redis. Rate limiting (sliding
  window per route/user or IP) **fails open** on Redis errors; it is protective,
  never a security boundary.
- Cookie-authenticated unsafe requests require a trusted `Origin`
  (`ALLOWED_ORIGINS` plus the configured client URLs).
- Structured logs with request ids; no secrets, card data or client secrets are
  persisted or logged.

## Environment

Copy `.env.example` to `.env` and fill in values. Key variables:

| Variable                                     | Purpose                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                               | Neon pooled connection string used at runtime                           |
| `DIRECT_DATABASE_URL`                        | Neon direct connection string used by migrations/constraints CLI        |
| `DB_POOL_MAX`                                | Prisma pool size per service (default 10)                               |
| `OUTBOX_SWEEP_INTERVAL_MS`                   | Fallback outbox sweep interval (default 20 minutes)                     |
| `REDIS_DATABASE_URL`                         | Redis connection (required in production; locally optional)             |
| `KAFKA_BROKER`, `KAFKA_USERNAME`, `KAFKA_PASSWORD` | Kafka credentials (required in production; optional locally)      |
| `ACCESS_TOKEN_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE` | Must match identity-service access token settings               |
| `INTERNAL_SERVICE_SECRET`                    | Shared HMAC secret for identity/catalog internal calls                  |
| `IDENTITY_SERVICE_URL`, `CATALOG_SERVICE_URL` | Base URLs of the upstream services                                     |
| `STRIPE_SECRET_KEY`                          | Stripe **test-mode** secret key (`sk_test_...` / `rk_test_...`)          |
| `STRIPE_WEBHOOK_SECRET`                      | Stripe webhook signing secret (`whsec_...`)                             |
| `PAYMENT_WINDOW_MS`                          | How long a pending order holds its derived reservation (default 30 min) |
| `SUPPORTED_CURRENCIES`                       | Comma-separated allowed ISO 4217 codes (default `USD,EUR,GBP,CAD,AUD`)  |
| `CUSTOMER_CLIENT_URL`, `SELLER_CLIENT_URL`, `ADMIN_CLIENT_URL` | Trusted browser origins for cookie-authenticated writes |

## Setup and migrations

```bash
cp services/order-service/.env.example services/order-service/.env
pnpm --filter order-service exec prisma generate
pnpm --filter order-service exec prisma migrate deploy
# Apply CHECK constraints and the append-only ledger trigger after migrations:
pnpm --filter order-service run db:constraints   # uses psql with DIRECT_DATABASE_URL
# or: psql "$DIRECT_DATABASE_URL" -f services/order-service/prisma/constraints.sql
pnpm --filter order-service dev
```

The Dockerfile builds from the monorepo root with `turbo prune`:

```bash
docker build -f services/order-service/Dockerfile -t order-service .
```

## Tests

```bash
# Unit tests: no live Postgres, Redis, Kafka or Stripe required.
pnpm --filter order-service test

# Real-PostgreSQL integration suite (auto-skips unless gated):
ORDER_TEST_DATABASE_URL=postgresql://user:pass@host:5432/order_test \
  pnpm --filter order-service test:integration
```

The integration suite applies the baseline migration and `constraints.sql`
idempotently to a disposable database. It covers two concurrent checkouts
competing for the last unit (exactly one wins, the other gets
`409 INSUFFICIENT_STOCK`) and database trigger rejection of ledger
UPDATE/DELETE/TRUNCATE plus negative amount CHECK violations. Unit tests inject
a fake `PaymentProvider` implementation instead of calling Stripe.
