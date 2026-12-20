# catalog-service — production plan

Built from `TODO.md`, following `AGENTS.md`. This document is the contract;
deviations found during the build are listed at the end of the work, not
silently folded in.

## Decisions (defaults approved by maintainer, 2026-12-12)

- **D1 Outbox adapter, not a poller rewrite.** The shared `OutboxPoller`
  (`packages/kafka/src/types.ts`) is Prisma-shaped. catalog-service supplies a
  Mongoose delegate adapter (`src/events/mongoOutboxAdapter.ts`) — the single
  translation point — and reuses the shared engine unchanged except D2.
- **D2 Envelope fix (prerequisite).** The poller published only the inner
  payload (`outboxPoller.ts` `value: event.payload`) while consumers expect
  `{eventType, aggregateId, payload}`. Fix: poller constructs the envelope
  from row columns. Ships before catalog publishes anything.
- **D3 Notification unknown-event skip (prerequisite).** Well-formed domain
  events with an unhandled `eventType` are ACK-skipped (log), never poisoned
  to the DLQ. Malformed JSON / missing type still DLQ.
- **D4 `aggregateId` is `z.string().min(1)`** in the shared envelope. Catalog
  entity ids are Mongo ObjectId hex; cross-service user/seller ids remain
  `z.uuid()` in payloads.
- **D5 Shop moderation (account-rules update, 2026-12-19).** Identity emits
  `user.suspended|reinstated|deleted|restored` (no seller lifecycle events).
  Shops are created `PENDING`; admins moderate to `ACTIVE`/`REJECTED`/
  `SUSPENDED` with reason/reviewer metadata; sellers cannot self-publish.
  Shop creation first checks fresh account status via the signed identity
  endpoint `GET /internal/users/:id/status` (unverified → 403
  `EMAIL_NOT_VERIFIED`, suspended/deleted → 403 `ACCOUNT_SUSPENDED` /
  `ACCOUNT_DELETED`; fail closed 503 `IDENTITY_UNAVAILABLE`). Account-state
  events toggle `accountHidden` on the shop without overwriting moderation
  `status`.
- **D6 Review edit resets moderation.** Editing an APPROVED review returns it
  to PENDING and removes its aggregate contribution in the same transaction.
- **D7 Slugs.** Globally unique (routes address products by slug), immutable
  after creation. Auto-slugified from name/title; supplied slug must match
  `^[a-z0-9]+(?:-[a-z0-9]+)*$`; auto-generated collisions retry with `-2…-5`
  suffixes, supplied collisions → 409.
- **D8 Search.** Mongo `$text` on `title`/`description`; relevance sort uses
  `$textScore`; cursor encodes `{score, id}`. Atlas Search is backlog.
- **D9 Image upload (maintainer decision, overrides TODO out-of-scope).**
  Multer disk storage into `<service-root>/uploads/` (temp only), then upload
  to Cloudinary via `cloudinary` SDK behind an ImageProvider interface
  (adapter pattern, mirroring notification's Resend provider), then delete the
  temp file in a `finally`. Internally images are stored as
  `{url, publicId}` subdocuments (publicId enables asset cleanup on
  replace/remove); public DTOs expose `images: string[]` and shop
  `logo`/`banner` URLs only, per TODO. Temp files are also swept once at
  startup (files older than 1h) so a crash cannot leak them forever; no
  recurring timer. JSON URL assignment via PATCH stays supported (publicId
  null) for API clients that manage assets externally.

## Scope additions approved with the plan (§8 of the planning session)

1. Consume `user.suspended`/`user.deleted` → set shop `accountHidden`
   (storefront reads hide the shop and products via the shop join);
   `user.reinstated`/`user.restored` → clear `accountHidden`.
2. Admin moderation queue `GET /admins/reviews?status=` and admin shop/product
   lists.
3. `GET /customers/reviews/:productId` (own review for a product).
4. Public `GET /shops` (ACTIVE only, cursor, `q` on name).
5. Structured `actorId` logging on admin suspend/moderate actions.
   (No audit collection — YAGNI.)

Everything else from planning §8 (Idempotency-Key, facet counts, Atlas
Search, category tree, verified-purchase, cache headers, gateway signing,
seller-lifecycle producers in identity, metrics, seed script) lives in
`docs/backlog.md`.

## Data model

Common: `timestamps`, `strict`, explicit indexes, `autoIndex:false` in
production (`src/scripts/syncIndexes.ts` runs `syncIndexes()` for all models;
runbook warns it drops orphan indexes). Money is always
`priceAmountMinor: int` + `priceCurrency: /^[A-Z]{3}$/`. Cross-service ids
(`ownerId`, `sellerId`, `userId`) are plain strings (identity UUIDs) — no
ObjectId refs across services, no reads of identity's database. Same-service
refs (`shopId`, `categoryId`, `parentId`, `productId`) are `ObjectId`.

| Collection | Fields beyond TODO.md | Indexes |
|---|---|---|
| shops | `ratingSum` (hidden), `version` (hidden, +1 per mutation, carried in events), `statusReason/statusReviewedBy/statusReviewedAt`, `accountHidden`, `logoPublicId/bannerPublicId` (hidden) | `ownerId` unique, `slug` unique, `{status:1,accountHidden:1,_id:-1}` |
| categories | `description?` | `slug` unique, `{parentId:1,name:1}` |
| products | `ratingSum`, `version` (hidden) | `slug` unique, `{shopId:1,status:1,createdAt:-1,_id:-1}`, `{categoryId:1,status:1,createdAt:-1,_id:-1}`, `{sellerId:1,status:1}`, `{'attributes.name':1,'attributes.value':1}`, text `{title,description}`, `{status:1,priceAmountMinor:1,_id:1}` |
| reviews | — | `{productId:1,userId:1}` unique, `{productId:1,status:1,createdAt:-1,_id:-1}`, `{shopId:1,status:1}`, `{status:1,createdAt:-1,_id:-1}` |
| outbox_events | Mongo mirror of identity's table (same fields) | `{status:1,lockedAt:1,createdAt:1}` |
| processed_events | consumer dedup: `{eventId (=Kafka key),eventType,aggregateId,processedAt}` | `eventId` unique, TTL 30d on `processedAt` |

Category rules: parent must exist; no self-parent; cycle-walk on reparent
(depth cap 10); delete → 409 when children or products reference it.
Transactions: `withTransaction` with TransientTransactionError retry (≤3);
entity write + rating deltas + outbox row commit together, `triggerOutbox()`
only after commit. Ratings are delta-maintained (`$inc` on sum/count, then
recompute `ratingAvg = round1(sum/count)`) under a status-guarded
`findOneAndUpdate` so concurrent moderation is idempotent-safe.

## Routes (mounted at `/api/v1`; route decides role, as in identity)

Public: `GET /shops`, `GET /shops/:slug`, `GET /categories`,
`GET /products`, `GET /products/:slug`, `GET /products/:id/reviews`.
Only `ACTIVE` shops with `accountHidden != true` (public shop reads), and
`ACTIVE` products of those shops (aggregation `$lookup`).

`GET /products` query: `categoryId|categorySlug`, `shopId|shopSlug`,
`priceMinMinor/priceMaxMinor`, repeatable `attr=name:value` (≤10, `$elemMatch`
per pair), `q`, `sort=newest|price_asc|price_desc|rating_desc|relevance`,
cursor pagination, limit clamped 1–50 (default 20), slug tiebreak by `_id`.

Sellers (`SELLER` active role; ownership from JWT subject only, scoped
queries → 404 on mismatch): `POST|GET /sellers/shop`, `PATCH
/sellers/shop`, `PATCH /sellers/shop/settings`, `POST|GET
/sellers/products`, `GET|PATCH /sellers/products/:id`,
`POST /sellers/shop/logo`, `POST /sellers/shop/banner` (multer→Cloudinary),
`POST /sellers/products/:id/images`, `DELETE /sellers/products/:id/images`
(body `{url}`, destroys the Cloudinary asset when publicId known).
`POST /sellers/shop` starts in `PENDING` and requires the signed identity
account-status gate (verified, not suspended/deleted).

Customers (`CUSTOMER`): `PUT /customers/products/:productId/review`
(upsert; 404 unless product publicly visible; 403 when reviewer is the
product's seller), `GET /customers/reviews/:productId`.

Admins (`ADMIN|SUPER_ADMIN`): categories CRUD; `GET /admins/shops`,
`PATCH /admins/shops/:id/status` (`ACTIVE|REJECTED|SUSPENDED`, reason
required for `REJECTED`/`SUSPENDED`, records reviewer/time);
`GET /admins/products`, `PATCH /admins/products/:id/status`;
`GET /admins/reviews`, `PATCH /admins/reviews/:id/status`.

Internal (HMAC only): `POST /internal/products/batch`
`{productIds:[hex ≤100]}` → `{items:[snapshot…], missingIds:[…]}` in request
order, inventory excluded (order-service owns stock).

No DELETE for shops/products (SUSPENDED/ARCHIVED are the soft equivalents).

## Auth, uploads, events

- JWT: copy identity's `authenticate`/`requireRole` shape (HS256 pinned,
  `iss`/`aud` enforced, claims `id/email/role/activeRole/tokenType`), local
  role union instead of Prisma enums. Env values must match identity exactly
  (`ACCESS_TOKEN_SECRET`, `JWT_ISSUER=nexus-identity`,
  `JWT_AUDIENCE=nexus-clients`). Cookie + Bearer both accepted; trusted-origin
  guard copied for cookie-authenticated mutations.
- Internal calls: copy HMAC pattern, fix future-timestamp hole
  (`Math.abs(now-ts) > window`), `timingSafeEqual`. `src/lib/identityClient.ts`
  calls identity's `GET /api/v1/internal/users/:id/status` with signed GET,
  3s timeout, 3 attempts with backoff, and an in-memory circuit breaker
  (5 failures / 30s reset); every failure fails closed as 503
  `IDENTITY_UNAVAILABLE`.
- Uploads: multer `diskStorage` → `uploads/` at service root (gitignored),
  5MB/file, jpeg/png/webp only, max 10 images/product total. Flow: save temp
  → Cloudinary upload → DB tx attaches `{url,publicId}` + `product.updated`/
  `shop.updated` outbox → `finally` unlink temp files; on DB failure destroy
  just-uploaded assets (compensation); on replace/remove destroy old asset
  after commit (best-effort, logged). Startup sweep deletes `uploads/*`
  older than 1h. Cloudinary env: `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET`;
  unconfigured → upload endpoints 503, JSON paths unaffected.
- Events produced: `product.created|updated|archived`, `shop.created|updated`
  (snapshots include `version`, money split, first image). Consumed:
  `user.suspended|deleted` (set `accountHidden`), `user.reinstated|restored`
  (clear `accountHidden`). Consumer: peek type → Zod validate handled types →
  dedup claim in same tx as update → version guard → poison (malformed handled
  type) DLQ+ACK, transient errors rethrow for redelivery. No auto-redrive of
  DEAD.

## Ops

Port 5001. `MONGODB_URI`, `MONGO_POOL_MAX` (default 10). Health endpoint is
DB-free. Deploy order: notification skip-fix → kafka envelope fix → catalog
(`db:sync-indexes` before traffic) → gateway `CATALOG_SERVICE_URL`. Rollback:
remove gateway proxy; schema additions are additive.

## Deviations from this plan

- **Image upload implemented** (D9): `TODO.md` lists uploads as out of scope,
  but the maintainer directed Multer → Cloudinary → temp-delete as the
  product-image mechanism, so it shipped in Phase 3 instead of backlog.
- **`validateRequest` writes parsed values back** (`req.validatedQuery` for
  query, since Express 5 `req.query` is read-only) rather than copying
  identity-service's parse-and-discard behaviour.
- **`verifyInternalCall` uses an absolute timestamp window** (future
  timestamps rejected), fixing identity-service's stale-only check.
- **Prerequisite fixes shipped in Phase 0:** shared poller publishes the
  canonical envelope (D2), notification ACK-skips unknown event types (D3),
  envelope `aggregateId` widened to string (D4).
- **Approved §8 additions shipped:** `GET /shops`, admin lists + moderation
  queue, `GET /customers/reviews/:productId`, `user.deleted/restored`
  consumer, admin `actorId` logging.
- **Test DB:** suites default to a single-node in-memory replSet but accept
  `CATALOG_TEST_MONGODB_URI` for environments where the memory-server
  binary cannot load OpenSSL (verified against a local replSet container).
- **Category delete product-guard** landed with the product module
  (Phase 3), not Phase 2 as sequenced above.
- **Account-rules refactor (2026-12-19):** shop statuses changed from
  `DRAFT/ACTIVE/ARCHIVED` to `PENDING/ACTIVE/REJECTED/SUSPENDED` with
  reviewer/reason metadata; seller self-publish route removed; shop creation
  added the signed identity account-status gate with retries/circuit breaker;
  identity `seller.*` events and the dormant seller-lifecycle consumer were
  removed in favor of `user.suspended|reinstated|deleted|restored` toggling
  `accountHidden`.
- Dockerfile uses `turbo prune` (required for `workspace:*` deps); building
  it needs a Docker daemon + monorepo-root context — not exercised in the
  build environment (no daemon; verified via tsx boot + full test suite).
