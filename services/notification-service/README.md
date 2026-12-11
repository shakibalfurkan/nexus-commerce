# Notification Service

Email notification delivery microservice for the Nexus Commerce platform.

## Responsibilities

- Consume domain events from Kafka and send transactional email
- Render email templates with React Email (`@react-email/render`)
- Deliver email through Resend's HTTP API
- Per-recipient rate limiting, retries with backoff, and a circuit breaker
- Idempotent processing with a `NotificationLog` audit row per event
- Route poison messages and exhausted retries to the dead-letter queue

This service is a **consumer only**: it has no outbox table and does not publish
domain events. Its only Kafka writes are dead-letter messages.

## Tech Stack

- **Runtime:** Node.js 24, TypeScript
- **Framework:** Express 5
- **Database:** PostgreSQL via Prisma ORM (Neon)
- **Templates:** React Email (`.tsx` templates rendered to HTML)
- **Email:** Resend HTTP API
- **Messaging:** Kafka (Aiven)

## Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable             | Description                                       |
| -------------------- | ------------------------------------------------- |
| `DATABASE_URL`       | Neon pooled PostgreSQL connection string          |
| `DIRECT_DATABASE_URL`| Neon direct connection string (Prisma CLI only)   |
| `DB_POOL_MAX`        | Prisma pool size (default 10)                     |
| `REDIS_DATABASE_URL` | Redis connection string                           |
| `KAFKA_BROKER`       | Kafka broker address                              |
| `RESEND_API_KEY`     | Resend API key                                    |
| `RESEND_FROM_EMAIL`  | Sender address                                    |

Full list available in `.env.example`.

## Development

```bash
# From monorepo root
pnpm dev --filter=notification-service
```

## Prisma

Generate Prisma client after schema changes:

```bash
pnpm --filter=notification-service exec prisma generate
```

Run migrations:

```bash
pnpm --filter=notification-service exec prisma migrate deploy
```

## Events Consumed

| Event Type                       | Description                              |
| -------------------------------- | ---------------------------------------- |
| `email.verification.otp.sent`    | Registration / email verification OTP   |
| `password.reset.requested`       | Password reset link                      |
| `account.restore.requested`      | Account restore OTP                      |
| `user.registered`                | Welcome email after account creation     |
