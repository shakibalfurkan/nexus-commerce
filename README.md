# Nexus Commerce

An event-driven multivendor e-commerce platform built as TypeScript microservices in a Turborepo monorepo. It runs entirely on free-tier infrastructure, and those constraints shaped the design (see [Engineering decisions](#engineering-decisions)).

**Live demo:** _coming soon_ · **Architecture decisions:** [`docs/adr`](docs/adr)

## Highlights

- **Transactional outbox:** events are written in the same database transaction as the business change, then published to Kafka by a shared outbox engine triggered on commit, with a 20-minute fallback sweep.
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
  ID --> IDDB[("Neon PostgreSQL<br/>neondb")]
  CAT --> CATDB[("catalog_db<br/>MongoDB")]
  ORD --> ORDDB[("order_db<br/>PostgreSQL")]
  ID --> RED[("Redis<br/>refresh tokens, rate limits")]
  ORD --> RED
  ID -- outbox --> K["Kafka<br/>domain-events, dead-letter-queue"]
  ORD -- outbox --> K
  K --> NTF["notification-service"]
  NTF --> NTFDB[("Neon PostgreSQL<br/>neondb")]
  NTF --> MAIL["Resend (email)"]
  K -- DLQ --> ID
```

## Services

| Service                | Responsibility                                                                                                                                                 | Database                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `api-gateway`          | Single public entrypoint: routing, CORS, rate limiting, signed internal calls                                                                                  | None                                |
| `identity-service`     | Registration, login, OTP, password reset, JWT and refresh rotation, profiles, roles, account delete/restore, admin operations, central DLQ storage and redrive | Neon PostgreSQL (`neondb`), Redis     |
| `notification-service` | Consumes domain events, sends email via Resend, idempotency, retries, audit log                                                                                | Neon PostgreSQL (`neondb`)            |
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
| PostgreSQL (one database per service)         | Neon     | `neondb` (identity, notification)            |
| MongoDB                                       | Atlas M0 | `catalog_db`                                 |
| Redis                                         | Upstash  | Refresh tokens, rate limiting, cart, caching |
| Kafka                                         | Aiven    | `domain-events`, `dead-letter-queue`         |

Key patterns are one database per service and no cross-service database reads. Services talk through API calls or Kafka events only.

## Event-driven design

1. A service writes its business change and an `OutboxEvent` row in **one transaction**.
2. After that transaction commits, the service triggers the shared drain (`packages/kafka`). It claims pending rows, publishes them to Kafka, and marks each completed only after Kafka acknowledges it. There is no constant poller: startup drains leftover rows, and a fallback sweep every 20 minutes catches a missed trigger without keeping Neon compute awake.
3. A failed publish is retried with exponential backoff (capped at the sweep interval). After max retries the row becomes `DEAD` and a message is published to `dead-letter-queue`.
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
| 0001 | Outbox delivery strategy — uniform shared engine (superseded by 0009)                                                                           |
| 0002 | Role-specific auth flows, admin invites, and role sync                                                                                          |
| 0007 | Account deletion lifecycle: 30-day owner restore, 60-day admin restore                                                                          |
| 0008 | Super-admin bootstrap                                                                                                                           |
| 0009 | Event-triggered outbox delivery on Neon (supersedes 0001)                                                                                       |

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
│   ├── kafka/             # EventBus, event-triggered outbox drain, DLQ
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
| `DATABASE_URL`                                     | Neon pooled connection string used at runtime     |
| `DIRECT_DATABASE_URL`                              | Neon direct connection string used by Prisma CLI  |
| `DB_POOL_MAX`                                      | Prisma pool size per service (default 10)         |
| `OUTBOX_SWEEP_INTERVAL_MS`                         | Fallback outbox sweep interval (default 20 min)   |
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
| Merge auth and user into `identity-service`                     | ✅ Done        |
| Account delete and restore lifecycle                            | ✅ Done        |
| Central DLQ storage and admin redrive                           | ✅ Done        |
| `api-gateway`                                                   | ✅ Done        |
| `catalog-service`, `order-service`                              | 📋 Planned     |
| `customer-web`, `dashboard`                                     | 📋 Planned     |
| Automated tests and CI                                          | 📋 Planned     |
| Deployment (Render for services, Vercel for frontends)          | 📋 Planned     |

## License

MIT
