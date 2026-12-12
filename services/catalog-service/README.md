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
pnpm test              # vitest + replica-set Mongo + supertest
```

Tests need transactions, so they require a replica set: by default an
in-memory single-node replSet (`mongodb-memory-server`); set
`CATALOG_TEST_MONGODB_URI` to use an external one instead (e.g.
`podman run -p 27099:27017 mongo:7 mongod --replSet rs0` + `rs.initiate(...)`
— needed on hosts where the memory-server binary cannot load OpenSSL libs).

## API (mounted at `/api/v1`, proxied by gateway under `/catalog-service`)

| Surface | Routes |
|---|---|
| Public | `GET /shops`, `GET /shops/:slug`, `GET /categories`, `GET /products`, `GET /products/:slug`, `GET /products/:id/reviews` |
| Sellers | `POST|GET /sellers/shop`, `PATCH /sellers/shop[/settings|/status]`, `POST /sellers/shop/logo`, `POST /sellers/shop/banner`, `POST|GET /sellers/products`, `GET|PATCH /sellers/products/:id`, `POST|DELETE /sellers/products/:id/images` |
| Customers | `PUT /customers/products/:productId/review`, `GET /customers/reviews/:productId` |
| Admins | categories CRUD under `/admins/categories`; `GET /admins/shops`, `PATCH /admins/shops/:id/status`; `GET /admins/products`, `PATCH /admins/products/:id/status`; `GET /admins/reviews`, `PATCH /admins/reviews/:id/status` |
| Internal | `POST /internal/products/batch` (HMAC) |

Auth: identity-service JWT (cookie or Bearer; role from the token's active
role). Ownership always from the token subject. Internal signing:
`HMAC-SHA256(secret, "POST:/api/v1/internal/products/batch:<unix-ms>:<JSON body>")`
in `x-internal-signature` / `x-internal-timestamp` headers, 5-minute window.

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
`shop.created|updated`. Consumed: `user.deleted` (suspend shop),
`user.restored` (shop → DRAFT), and contract-first dormant
`seller.approved|suspended|reinstated` (no producer in identity yet).
Consumers are idempotent (processed-events claim in the same transaction),
version-guarded where applicable, and poison messages go to the DLQ topic.
There is **no automatic redrive** — DEAD outbox rows and DLQ messages are
handled manually via the identity-service admin DLQ UI.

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
