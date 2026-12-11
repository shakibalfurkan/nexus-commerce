# Notification Service

Email notification delivery microservice for the Nexus Commerce platform.

## Responsibilities

- Send transactional emails (welcome emails, OTP codes, password resets)
- Email template rendering via EJS
- Kafka consumer for notification events
- Retry logic with dead-letter queue for failed deliveries
- Notification logging and status tracking

This service is a **consumer only**: it has no outbox table and does not publish
domain events. Its only Kafka writes are dead-letter messages.

## Tech Stack

- **Runtime:** Node.js 24, TypeScript
- **Framework:** Express 5
- **Database:** PostgreSQL via Prisma ORM (Neon)
- **Templates:** EJS
- **Email:** Nodemailer
- **Messaging:** Kafka (event-driven notifications)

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
pnpm --filter=notification-service exec prisma migrate dev
```

## Events Consumed

| Event Type           | Description                     |
| -------------------- | ------------------------------- |
| `email.send_welcome` | Send welcome email to new users |
| `email.send_otp`     | Send OTP verification email     |
