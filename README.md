# Nexus Commerce

An event-driven multivendor e-commerce platform built as TypeScript microservices in a Turborepo monorepo. It runs entirely on free-tier infrastructure, and those constraints shaped the design (see [Engineering decisions](#engineering-decisions)).

**Live demo:** _coming soon_ · **Architecture decisions:** [`docs/adr`](docs/adr)

## Highlights

- **Transactional outbox:** events are written in the same database transaction as the business change, then published to Kafka by a shared poller.
- **Dead-letter handling:** failed events from any service flow to one DLQ topic and are stored centrally for admin review and manual redrive.
- **Secure sessions:** short-lived JWT access tokens, rotating refresh tokens stored hashed in Redis, and reuse detection that revokes the whole token family.
- **Idempotent consumers** with retry, backoff, and an audit log for every notification.
- **Polyglot persistence:** PostgreSQL where transactions matter, MongoDB where product data is flexible, Redis for ephemeral state.

## Architecture

```mermaid
flowchart TB
  CW["customer-web<br/>Next.js"] --> GW
  DASH["dashboard<br/>React: sellers + admins"] --> GW
  GW["api-gateway"] --> ID["identity-service"]
  GW --> CAT["catalog-service"]
  GW --> ORD["order-service"]
  ID --> IDDB[("identity_db<br/>PostgreSQL")]
  CAT --> CATDB[("catalog_db<br/>MongoDB")]
  ORD --> ORDDB[("order_db<br/>PostgreSQL")]
  ID --> RED[("Redis<br/>refresh tokens, rate limits")]
  ORD --> RED
  ID -- outbox --> K["Kafka<br/>domain-events, dead-letter-queue"]
  ORD -- outbox --> K
  K --> NTF["notification-service"]
  NTF --> NTFDB[("notification_db<br/>PostgreSQL")]
  NTF --> MAIL["Resend (email)"]
  K -- DLQ --> ID
```

## Services

| Service                | Responsibility                                                                                                                                                 | Database                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `api-gateway`          | Single public entrypoint: routing, CORS, rate limiting, signed internal calls                                                                                  | None                                |
| `identity-service`     | Registration, login, OTP, password reset, JWT and refresh rotation, profiles, roles, account delete/restore, admin operations, central DLQ storage and redrive | PostgreSQL `identity_db`, Redis     |
| `notification-service` | Consumes domain events, sends email via Resend, idempotency, retries, audit log                                                                                | PostgreSQL `notification_db`        |
| `catalog-service`      | Shops, products, product attributes, reviews, store settings                                                                                                   | MongoDB Atlas                       |
| `order-service`        | Cart, orders, inventory, payments and an immutable payment ledger (isolated module/schema)                                                                     | PostgreSQL `order_db`, Redis (cart) |

All services expose REST APIs, validated with Zod at every boundary.

## Frontends

| App            | Stack                 | Audience                                             |
| -------------- | --------------------- | ---------------------------------------------------- |
| `customer-web` | Next.js, SSR-first    | Customers: browse shops and products, cart, checkout |
| `dashboard`    | React, TanStack Query | Sellers and admins, with role-based routes           |

The dashboard is a single app. Seller routes cover store, products, and orders. Admin routes cover users, shop moderation, and the dead-letter queue.

## Data stores

| Store                                         | Provider | Used for                                     |
| --------------------------------------------- | -------- | -------------------------------------------- |
| PostgreSQL (one instance, separate databases) | Aiven    | `identity_db`, `notification_db`, `order_db` |
| MongoDB                                       | Atlas M0 | `catalog_db`                                 |
| Redis                                         | Upstash  | Refresh tokens, rate limiting, cart, caching |
| Kafka                                         | Aiven    | `domain-events`, `dead-letter-queue`         |

Key patterns are one database per service and no cross-service database reads. Services talk through API calls or Kafka events only.

## Event-driven design

1. A service writes its business change and an `OutboxEvent` row in **one transaction**.
2. A shared poller (`packages/kafka`) claims pending rows every 5 seconds, publishes them to Kafka, and marks them completed.
3. A failed publish is retried with exponential backoff. After max retries the row becomes `DEAD` and a message is published to `dead-letter-queue`.
4. `identity-service` stores every dead letter centrally. Admins can inspect it and redrive it. Redrive is **manual only** for order and payment events.
5. Consumers are idempotent and deduplicate by event id.

Event types are lowercase and dot-separated, for example `user.registered`, `user.deleted`, `user.restored`, `email.verification.otp.sent`, `password.reset.requested`. Schemas and topic names live in `packages/event-contracts`.

## Security

- Passwords hashed with bcrypt and never logged.
- Short-lived access JWTs. Refresh tokens are stored as hashes in Redis, rotated atomically with a Lua script, and reuse revokes the whole token family.
- Redis sliding-window rate limiting (atomic Lua). It fails open on Redis errors, since it protects traffic and is not a security boundary.
- Role-based access control. A user can hold multiple roles, and the token carries the active one.
- Service-to-service calls are HMAC-signed with a timestamp window.
- Helmet and a CORS allowlist. Secrets only in environment variables. Structured logs with automatic redaction of secret fields.

## Engineering decisions

Trade-offs are recorded in [`docs/adr`](docs/adr):

| ADR  | Decision                                                                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 0001 | Turborepo monorepo with shared packages                                                                                                         |
| 0002 | Merge auth and user into `identity-service` (shared transaction boundary, always deployed together)                                             |
| 0003 | Outbox with an interval poller instead of LISTEN/NOTIFY or CDC (CockroachDB lacks LISTEN/NOTIFY, and CDC needs Kafka Connect, which isn't free) |
| 0004 | Central dead-letter handling in `identity-service`                                                                                              |
| 0005 | Refresh tokens in Redis with rotation and reuse detection                                                                                       |
| 0006 | Free-tier data store choices (Aiven connection limits, Atlas M0 limits, CockroachDB free plan closed to new accounts)                           |
| 0007 | Payments live inside `order-service` (one transaction for stock, order, payment)                                                                |
| 0008 | Account deletion lifecycle: 30-day owner restore, 60-day admin restore                                                                          |

The project uses microservices on purpose, to practice distributed patterns. At this scale, a modular monolith would also be a reasonable choice.

## Repository structure

```text
nexus-commerce/
├── apps/
│   ├── customer-web/
│   └── dashboard/
├── services/
│   ├── api-gateway/
│   ├── identity-service/
│   ├── notification-service/
│   ├── catalog-service/
│   └── order-service/
├── packages/
│   ├── kafka/             # EventBus, OutboxPoller, dead-letter helper
│   ├── event-contracts/   # event schemas, topic names
│   ├── logger/            # structured logging with redaction
│   ├── redis/
│   ├── errors/
│   ├── config/
│   └── ui/                # shared UI components
├── docs/adr/
├── AGENTS.md
└── turbo.json
```

Each service follows the same layout:

```text
src/
├── config/        # plain settings from env
├── lib/           # live clients (prisma, redis, kafka)
├── repositories/  # entity-specific data access
├── services/      # business logic
├── events/        # eventBus, outbox wiring, consumers
├── modules/       # routes, controllers, validation
├── middlewares/
└── utils/
```

## Getting started

Requires Node.js (LTS) and pnpm, plus access to PostgreSQL, Redis, Kafka (and MongoDB for `catalog-service`).

```bash
git clone https://github.com/<your-username>/nexus-commerce.git
cd nexus-commerce
pnpm install

# per service: copy the env template, fill it in, then migrate
cp services/identity-service/.env.example services/identity-service/.env
pnpm --filter=identity-service exec prisma generate
pnpm --filter=identity-service exec prisma migrate deploy

pnpm dev
```

Common environment variables (each service has its own `.env.example`):

| Variable                                           | Purpose                                           |
| -------------------------------------------------- | ------------------------------------------------- |
| `DATABASE_URL`                                     | PostgreSQL connection string (Aiven requires TLS) |
| `REDIS_DATABASE_URL`                               | Redis connection                                  |
| `KAFKA_BROKER`, `KAFKA_USERNAME`, `KAFKA_PASSWORD` | Kafka credentials                                 |

Secrets for JWT signing, internal request signing, and the email provider are documented in each `.env.example`.

## Project status

| Area                                                            | Status         |
| --------------------------------------------------------------- | -------------- |
| Registration, login, JWT, refresh rotation with reuse detection | ✅ Done        |
| OTP email verification and password reset                       | ✅ Done        |
| Shared transactional outbox and DLQ publishing                  | ✅ Done        |
| Notification service (Resend, idempotency, retries)             | ✅ Done        |
| Redis sliding-window rate limiting                              | ✅ Done        |
| Merge auth and user into `identity-service`                     | 🚧 In progress |
| Account delete and restore lifecycle                            | 🚧 In progress |
| Central DLQ storage and admin redrive                           | 🚧 In progress |
| `api-gateway`                                                   | 🚧 In progress |
| `catalog-service`, `order-service`                              | 📋 Planned     |
| `customer-web`, `dashboard`                                     | 📋 Planned     |
| Automated tests and CI                                          | 📋 Planned     |
| Deployment (Render for services, Vercel for frontends)          | 📋 Planned     |

## License

MIT
