# Nexus — Project Rules

Formerly ClassyShop — never use old name in code/docs/commits.

## Stack & Shape

3 frontends: Next.js customer storefront (SSR-first, SEO/perf-critical), a
seller dashboard, and an admin dashboard (both client-heavy SPAs, separate
origins; admin never shares an origin or bundle with seller). See ADR 0012.
Backend: Node/TS microservices, REST APIs —

- `api-gateway`: only public entrypoint
- `identity-service`: auth, users, roles, admin ops, central DLQ storage
- `notification-service`: Kafka consumer, email via Resend
- `catalog-service`: shops, products, reviews
- `order-service`: cart, orders, inventory, payments

Turborepo: `apps/`, `services/`, `packages/`, `docs/adr/`.
Free-tier only, no card on file: Neon Postgres (scale-to-zero, pooled
connections, one database per service), Aiven Kafka (5-topic cap), MongoDB
Atlas M0, Upstash Redis (shared), Resend, Render.

## Architecture (non-negotiable)

- No cross-service DB reads — API calls or Kafka events only.
- **identity-service** owns all user and auth state (credentials, profiles,
  roles, sessions). There is no separate user replica anywhere.
- **order-service** owns orders, inventory, and payments. Payments live in their
  own module and database schema, written in the same DB transaction as the
  order and stock change. Payment code never leaks outside that module.
- Only `api-gateway` is public. Downstream services accept calls only from the
  gateway or other services, via signed internal requests (see Security).
- Domain logic never imports Express/Prisma/Kafka/vendor SDKs directly — adapter
  layer + interface only.
- Shared packages only when 2+ services actually consume them — justify in one
  line.
- `src/config/` holds plain settings only (env-derived values, no side effects,
  no live connections). `src/lib/` holds instantiated clients/resources built
  from that config (Redis, Prisma, Kafka clients — anything with a connection
  lifecycle / connect-disconnect). A file that calls `createXClient()` and
  exports a live instance belongs in `lib/`, never `config/`.
- `src/repositories/` holds entity-specific data access (direct Prisma calls
  scoped to one model). `src/utils/` holds generic, entity-agnostic helpers.
  A file that queries a Prisma model belongs in `repositories/`, never `utils/`.
- Neon Free scales compute to zero and bills CU-hours. Never add a tight or
  always-polling DB timer or a health check that queries the database — both
  keep the compute awake and burn the monthly budget. The only permitted
  recurring DB touch is the outbox fallback sweep (default 20 minutes).
  Runtime uses the pooled `DATABASE_URL` (Neon `-pooler` host);
  `DIRECT_DATABASE_URL` is CLI/migration-only.
- Prisma pool `max` is `DB_POOL_MAX` (default 10) per service. Raise it only
  after checking total connections across every service and Neon's limit
  (~112 direct connections / 10,000 pooled clients on Free).
- When multiple valid solutions exist, prefer the simplest one that meets the
  requirement — do not add abstraction, configuration, or indirection for
  hypothetical future needs. If a simpler pattern already used elsewhere in
  the codebase solves the problem, reuse it rather than introducing a new
  one. Flag trade-offs explicitly rather than silently picking the more
  complex option.

## Security

Zod validation at every external boundary (HTTP + Kafka payloads). Bcrypt
passwords, never logged/stored plaintext. Short-lived JWT access tokens.
Refresh tokens live in Redis (`identity:refresh:<credentialId>:<familyId>`), stored
as hashes only, rotated atomically (Lua), and reuse of a rotated token revokes
the whole family. OTPs are stored hashed (HMAC), single-use, attempt-limited,
short TTL.

Redis sliding-window rate limits on public auth endpoints and on per-recipient
email sends. Rate limiter fails OPEN on Redis errors (connection drop, timeout)
— logs the failure and allows the request through; rate limiting is a protective
layer, not a security boundary, and should never block core traffic due to a
transient Redis issue.

Internal service-to-service calls use HMAC signatures over method + path +
timestamp + body with a short validity window, compared with `timingSafeEqual`.
Every non-public endpoint requires a valid signature.

Account deletion is soft delete with `deletedAt` and `deletedBy` (SELF | ADMIN).
Self-deleted accounts: owner may restore within 30 days via email OTP. Admin
may restore within 60 days. After 60 days nobody can restore. Admin deletes
cannot be restored by the owner. Deleting revokes all refresh token families.
The login response reveals "deleted" only after a correct password. Permanent
removal anonymizes personal data and keeps order and payment records.

Helmet + CORS locked to known origins in prod (gateway only; downstream
services are not browser-facing). Escape all HTML/template interpolation.
Secrets only in env vars, never logs/commits/bundles. Every protected endpoint:
authenticated → authorized → ownership-checked (no IDOR); owners act on
themselves via `/me` routes with the id taken from the JWT, never from the URL.
Destructive ops (force-push, reset --hard, DROP/TRUNCATE, prod mutation, Redis
flush) — explicit approval + rollback plan, every time.

## Kafka

At-least-once — all consumers idempotent (dedup table/key). Topics:
`domain-events`, `dead-letter-queue` (5-topic ceiling on Aiven free tier — flag
quota impact before adding one). Event types are lowercase dot-separated
(`user.registered`, `order.created`); schemas and topic names live in
`packages/event-contracts`. Wire envelope published by the outbox:
`{ eventType, aggregateId, payload }`, with trace context (`traceparent`,
`correlationId`) carried in Kafka message headers.

DB write + event publish → transactional outbox, always (the write takes the
transaction `tx` as a required argument, no fallback to a global client).
Outbox publish: exponential backoff, max 5 retries, then status DEAD plus a
message on the DLQ topic. External HTTP calls: backoff, max 3 retries, circuit
breaker.

DLQ messages from every service are stored centrally in identity-service for
admin review and manual redrive. No infinite retries.

Redis keys: `<service>:<purpose>:<id>`, never generic, always TTL.

Outbox delivery: event-triggered, uniform across all services (one mechanism,
no LISTEN/NOTIFY, no constant poller). Services call `triggerOutbox()` after a
committed transaction that wrote an outbox row, never inside it; startup drains
leftover rows; a fallback sweep runs every `OUTBOX_SWEEP_INTERVAL_MS` (default
20 minutes) to catch missed triggers. Shared engine in `packages/kafka`, never
duplicated per-service. See ADR 0009.

## Frontend

Skeleton loading matching real content shape — never a generic spinner (spinners
only for button-submit states). Three apps: storefront (`apps/customer-web`), seller
dashboard (`apps/seller-web`), admin dashboard (`apps/admin-web`) — admin never shares
an origin or bundle with seller. Storefront: SSR/server components by default,
strong CWV, WCAG 2.2 AA. Dashboards: typed API client + React Query (no fetch in
JSX); seller/admin isolation enforced server-side, never only in the UI.
Dashboards call the gateway through same-origin `/api/*` rewrites so each app
owns its cookie jar; auth routes stay per surface (no customer/seller merge).
Shared frontend packages start with `packages/ui` and `packages/api-client`
only — add another only when duplication actually appears. shadcn/ui lives only
in `packages/ui`, never per-app. Motion is default everywhere; GSAP +
ScrollTrigger reserved for storefront marketing/hero moments only.

## Code Quality

TS strict, no bare `any`. No `console.log` in prod — shared logger. No empty
catches. Structured logs with `requestId`/`correlationId`/`traceId` — never log
secrets/PII.

File naming: camelCase for all source files under `apps/`, `services/`,
`packages/` — never kebab-case or dot-separated words
(e.g. `resendEmailProvider.ts`, `emailProviderInterface.ts`,
`kafkaMessageTypes.ts`). Suffix roles MAY stay as a single dot-suffix
(`.interface`, `.error`, `.types`, `.config`) to mark kind, but the base name
is camelCase. Exception: React components stay PascalCase `.tsx`; config
`.json` and framework barrels are out of scope. No filename-lint plugin is
configured in the toolchain, so this is a documented manual convention —
enforce on review.

## Money (order-service payments module)

Integer minor units, explicit currency code, immutable ledger, idempotent
mutations, verified webhook signatures, never store raw card data. Payment
state changes and stock changes happen in one transaction with the order.

## Hard Forbidden

Cross-service DB access · secrets outside env vars · wildcard CORS in prod ·
disabled auth/rate-limits · infinite retries · non-idempotent financial/Kafka
mutations · missing DLQ · unescaped HTML · destructive DB/git ops without
approval · unjustified new dependencies · automatic redrive of DEAD events for
payment/order domains (manual admin review required — automatic redrive is
fine for low-stakes domains only).

## Workflow

One milestone at a time unless told otherwise. Conventional Commits,
service-scoped (scopes: gateway, identity, notification, catalog, order, kafka,
event-contracts, logger, db, docs, repo; e.g. `feat(notification): add resend
adapter`). ADR in `docs/adr/` for boundary, data-ownership, or vendor
decisions. Never add "Co-Authored-By: Claude" or any AI-attribution trailer to
commit messages — this repo is a job-search portfolio; commit authorship must
reflect the human author only.

Ask me before upgrading any dependency, including Next.js upgrade reminders.
