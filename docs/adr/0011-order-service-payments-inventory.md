# 0011 — order-service payments module, shared Postgres schema, derived inventory reservations, and Stripe test mode

- Status: Accepted
- Date: 2026-12-20
- Deciders: Nexus engineering

## Context

`order-service` owns cart, orders, inventory, payments and an immutable payment
ledger. The Nexus rules require strict service ownership (no cross-service DB
reads), payments kept inside a boundary module in the same transaction as order
and stock changes, integer money with an immutable ledger, and a portfolio
deployment that cannot accidentally move real money. The infrastructure is
free-tier: Neon Postgres scales to zero, Redis is shared and unreliable at
times, Aiven Kafka is capped at five topics, and Stripe test mode is available.

## Decision

- **Payments module boundary in code, shared database transaction on disk.**
  Payments live in `src/modules/payments/` with a `PaymentProvider` port, an
  official Stripe SDK adapter, `PaymentService`, and payment/ledger/webhook
  repositories. Orders/inventory code calls only `PaymentService` and payment
  DTOs; Stripe SDK types, payment repositories and provider ids never leak
  outside the module. All tables (`payments`, `payment_ledger_entries`,
  `webhook_events`) live in the `public` schema of the service's own
  PostgreSQL database (`order_db`), not a separate schema, so order, stock,
  payment, ledger and outbox writes commit or roll back in a single Prisma
  transaction. No other service reads these tables.
- **Append-only ledger enforced by the database.** Ledger entries use positive
  integer minor units with an explicit uppercase ISO 4217 currency, `CHARGE` or
  `REFUND` direction, and a unique idempotency key. `prisma/constraints.sql`
  adds CHECK constraints and triggers that reject UPDATE, DELETE and TRUNCATE
  on `payment_ledger_entries`; the application repository exposes only append
  and read operations.
- **Derived stock reservations.** `inventory_items` stores only physical
  `stockOnHand` (plus a version). Reservations are derived live from
  `order_items` belonging to orders with `status = PENDING_PAYMENT` and
  `expiresAt > now()`, so expiry frees capacity without a background job or
  stored counter. Checkout locks inventory rows in sorted order inside one
  transaction, enforces `stockOnHand - reserved >= quantity`, and stock is
  decremented only when payment settles. Overdue pending orders are lazily
  cancelled on customer reads/actions.
- **Stripe test mode only, official SDK adapter, lazy PaymentIntent creation.**
  Checkout writes an order and `PENDING` payment row without calling Stripe.
  `POST /orders/:id/pay` creates or resumes the PaymentIntent through the
  official `stripe` package using deterministic idempotency keys
  (`pay-intent:<paymentId>:initial` or `:replace:<previousProviderPaymentId>`).
  Config rejects any `STRIPE_SECRET_KEY` that is not a test-mode key
  (`sk_test_...`/`rk_test_...`) in every environment. The PaymentIntent client
  secret is retrieved from Stripe and returned to the client but never stored
  in the database; failed attempts stay `PENDING` with failure metadata, and
  canceled intents are replaced on the next `/pay`.
- **Webhook-driven settlement and late-payment auto-refund.** The gateway
  proxies `/order-service` before body parsing and only blocks
  `/api/v1/internal/*`, so `/api/v1/payments/webhook` receives the exact raw
  bytes and `Stripe-Signature`. The service verifies the signature with the
  official SDK over the Buffer before JSON parsing, deduplicates `eventId` in
  `webhook_events` inside the state-change transaction, and applies atomic
  state + ledger + outbox changes. A charge succeeding after the order was
  cancelled/expired is refunded at Stripe with a deterministic idempotency key
  and recorded as `CHARGE` + `REFUND` ledger rows with `order.refunded` /
  `payment.refunded` events (`LATE_PAYMENT`), without touching stock.
- **Cart in Redis without Lua.** One hash per user (`order:cart:<userId>`,
  30-day TTL) stores exact quantities; mutations set absolute values or delete
  fields, avoiding read-modify-write increments and Lua scripts. Cart storage
  fails closed without Redis; rate limiting fails open on Redis errors per the
  project rule.
- **Idempotency for checkout and admin refunds only.** Those two operations
  persist `(userId, scope, keyHash)` → request hash + status/body envelope in
  `idempotency_keys` inside the business transaction; replays return the same
  response and mismatched request hashes conflict. `/pay` is idempotent through
  Stripe keys and a compare-and-set on the payment row. Admin refunds use
  `order:refund:admin:<paymentId>` and restock only seller sub-orders that have
  not shipped or been delivered.
- **Outbox events through the shared engine.** Eight event types
  (`order.created`, `order.paid`, `order.cancelled`, `order.fulfilled`,
  `order.refunded`, `payment.succeeded`, `payment.failed`,
  `payment.refunded`) are defined and Zod-validated in
  `@nexus/event-contracts`; writes go through the shared `@nexus/kafka` outbox
  engine with post-commit `triggerOutbox()` and the 20-minute fallback sweep.

## Consequences

- One transaction preserves the invariant that an order cannot be paid without
  ledger/outbox rows, stock cannot drift from paid orders, and refunds cannot
  double-restock; the trade-off is that payment tables are not physically
  isolated from order tables and isolation is a module/API boundary plus
  database constraints.
- No orphan PaymentIntents are created at checkout, and client secrets never
  exist at rest; `/pay` must supply an `Idempotency-Key`-free but
  provider-idempotent retry path, which the stable keys and CAS cover.
- Stripe test mode is enforced in production, so no real charges can occur;
  flipping to live mode later requires an explicit config/code decision and ADR
  update.
- Late payments are safe (auto-refunded) even without provider cancellation on
  local expiry/cancel, because the succeeded webhook handles any charge on a
  cancelled/expired order.
- A real-Postgres integration suite gated by `ORDER_TEST_DATABASE_URL` is
  required to prove concurrency (last-unit checkout) and trigger-level ledger
  immutability; tests otherwise skip those cases cleanly without local
  Postgres.
- Derived reservations avoid drift but make availability queries slightly
  heavier (aggregate over active order items) and require lazy expiry/locking
  discipline at checkout and inventory updates.
