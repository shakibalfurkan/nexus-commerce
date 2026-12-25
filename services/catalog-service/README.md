# catalog-service

Shops, categories, products and reviews on MongoDB Atlas via Mongoose.
Public storefront reads, seller management, customer reviews, admin
moderation, signed internal batch endpoint for order-service, and
domain events over Kafka via the shared transactional outbox.
Full contract: `docs/plans/catalog-service.md`; decisions: `docs/adr/0010-*`.

## Run

```bash
cp .env.example .env   # MONGODB_URI (replica-set URI), shared JWT/HMAC secrets
pnpm db:sync-indexes   # create/update indexes (production: autoIndex is off)
pnpm dev               # port 5001 (tsx; workspace packages export TS sources)
pnpm build && pnpm start
pnpm test              # vitest + test/db.ts replica set (pinned 8.0.40) + supertest
```

Tests need transactions, so they require a replica set. `test/db.ts` is the
single test-environment setup/teardown module: it starts a single-node
in-memory replica set (MongoDB 8.0.40, matching the Atlas major/minor), exports
only `testDbUri`, connects/disconnects Mongoose, creates indexes, clears
collections between tests, and resets this service's Redis rate-limit keys so
runs do not inherit request counts. Set `CATALOG_TEST_MONGODB_URI` to use an
external replica set instead; the setup rejects a standalone server because
catalog tests use transactions. For an external replica set, e.g.
`podman run -p 27099:27017 mongo:8 mongod --replSet rs0` followed by
`rs.initiate()`, use that URI via `CATALOG_TEST_MONGODB_URI` when the
memory-server binary cannot run on the host.

## API (mounted at `/api/v1`, proxied by gateway under `/catalog-service`)

| Surface   | Routes                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public    | `GET /shops`, `GET /shops/:slug`, `GET /categories`, `GET /products`, `GET /products/:slug`, `GET /products/:id/reviews`                                                                                                  |
| Sellers   | `POST                                                                                                                                                                                                                     | GET /sellers/shop`, `PATCH /sellers/shop`, `PATCH /sellers/shop/settings`, `POST /sellers/shop/logo`, `POST /sellers/shop/banner`, `POST | GET /sellers/products`, `GET | PATCH /sellers/products/:id`, `POST | DELETE /sellers/products/:id/images` |
| Customers | `PUT /customers/products/:productId/review`, `GET /customers/reviews/:productId`                                                                                                                                          |
| Admins    | categories CRUD under `/admins/categories`; `GET /admins/shops`, `PATCH /admins/shops/:id/status`; `GET /admins/products`, `PATCH /admins/products/:id/status`; `GET /admins/reviews`, `PATCH /admins/reviews/:id/status` |
| Internal  | `POST /internal/products/batch` (HMAC)                                                                                                                                                                                    |

`POST /internal/products/batch` snapshots include `shopStatus` and
`shopAccountHidden` so callers can reject products from non-`ACTIVE` or
account-hidden shops. A missing referenced shop fails closed as
`shopStatus: "MISSING"`, `shopAccountHidden: true`.

Auth: identity-service JWT (cookie or Bearer; role from the token's active
role). Ownership always from the token subject.

Shop creation is gated by a fresh, signed identity-service call
(`GET /api/v1/internal/users/:id/status`, `IDENTITY_SERVICE_URL`): unverified
accounts get 403 `EMAIL_NOT_VERIFIED`, suspended/deleted accounts get 403
`ACCOUNT_SUSPENDED` / `ACCOUNT_DELETED`, and identity timeouts, retries
exhausted or an open circuit breaker fail closed with 503
`IDENTITY_UNAVAILABLE`. New shops start `PENDING`; only admins moderate shop
status (`ACTIVE`, `REJECTED`, `SUSPENDED` with a reason/reviewer); sellers
cannot self-publish.

Internal signing (`INTERNAL_SERVICE_SECRET`):
`HMAC-SHA256(secret, "<METHOD>:<path>:<unix-ms>:<JSON body>")` in
`x-internal-signature` / `x-internal-timestamp` headers, 5-minute absolute
window (catalog's `POST /internal/products/batch` is HMAC-verified; the
gateway blocks `/api/v1/internal/*` from public traffic).

## Image uploads

Multer stages files in `uploads/` (service root, gitignored), the service
uploads each to Cloudinary (`nexus-catalog/shops/<id>` /
`nexus-catalog/products/<id>` folders), attaches `{url, publicId}` in a
Mongo transaction, then deletes the temp file in a `finally`. Replacing a
shop logo/banner or removing a product image destroys the old Cloudinary
asset after commit; DB failures destroy freshly uploaded assets
(compensation). A startup sweep deletes temp files older than 1h.
Limits: 5MB/file, JPEG/PNG/WebP, ≤10 images/product.
Unset `CLOUDINARY_*` env → upload routes return 503; JSON image-URL
assignment via PATCH still works (`publicId` then null).

## Events

Produced (`domain-events` topic, canonical envelope, per-aggregate
monotonic `version`): `product.created|updated|archived`,
`shop.created|updated`. Consumed: `user.suspended` and `user.deleted` set
`accountHidden: true` on the owner's shop; `user.reinstated` and
`user.restored` clear it. `accountHidden` is kept separate from the admin
moderation `status`, so unhiding restores the exact moderator-owned state
(public shop reads require `status: ACTIVE` and `accountHidden != true`;
product visibility joins the same shop check). Consumers are idempotent
(processed-events claim in the same transaction), version-guarded where
applicable, and poison messages go to the DLQ topic. There is **no automatic
redrive** — DEAD outbox rows and DLQ messages are handled manually via the
identity-service admin DLQ UI.

## Runbooks

- **Indexes:** production runs `autoIndex:false`. Before a deploy serves
  traffic run `pnpm db:sync-indexes`. It calls each model's
  `syncIndexes()` — indexes not declared in schemas are dropped, so check
  logs on first run per environment.
- **Outbox DEAD rows:** query `outbox_events` for `status:"DEAD"` after a
  Kafka outage; inspect `lastError`, fix the cause, then manually reset
  rows to `PENDING` with `retryCount:0` (or let them ride the DLQ record in
  identity admin). Never bulk-reset payment/order-domain events (n/a here —
  catalog events are product/shop snapshots, still manual-review-first).
- **Stale uploads:** `uploads/` should be empty in steady state; anything
  older than 1h is swept at startup. Persistent leftovers mean cleanup is
  failing — check logs for `[Upload]`.

## Deploy order

notification skip-fix → kafka envelope fix → catalog (`db:sync-indexes`
first) → gateway `CATALOG_SERVICE_URL`. Shared secrets
(`ACCESS_TOKEN_SECRET`, `JWT_ISSUER/AUDIENCE`, `INTERNAL_SERVICE_SECRET`)
must match identity-service exactly; rotating one rotates all.
