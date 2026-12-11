# Identity Service

Identity microservice (authentication, users, roles, admin operations, central DLQ storage) for the Nexus Commerce platform.

## Responsibilities

- User registration with email/password
- JWT-based authentication (access + refresh tokens)
- Password reset flow
- Session management with refresh tokens
- Role-based access control (RBAC)
- Account lockout & security policies
- Outbox events for registration, admin invites, role changes, deletion and restore
- Audit logging

## Tech Stack

- **Runtime:** Node.js 24, TypeScript
- **Framework:** Express 5
- **Database:** PostgreSQL (Neon)
- **Cache:** Redis (Upstash)
- **Messaging:** Kafka (domain events via the transactional outbox)
- **Validation:** Zod

## Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable                   | Description                          |
| -------------------------- | ------------------------------------ |
| `DATABASE_URL`             | Neon pooled PostgreSQL URL (runtime) |
| `DIRECT_DATABASE_URL`      | Neon direct URL (Prisma CLI only)    |
| `DB_POOL_MAX`              | Prisma pool size (default 10)        |
| `OUTBOX_SWEEP_INTERVAL_MS` | Fallback outbox sweep (default 20m)  |
| `REDIS_DATABASE_URL`       | Redis connection string              |
| `JWT_ACCESS_TOKEN_SECRET`  | Secret for access tokens             |
| `JWT_REFRESH_TOKEN_SECRET` | Secret for refresh tokens            |
| `JWT_RESET_TOKEN_SECRET`   | Secret for password reset tokens     |
| `KAFKA_BROKER`             | Kafka broker address                 |

Full list available in `.env.example`.

## Development

```bash
# From monorepo root
pnpm dev --filter=identity-service
```

## Prisma

Generate Prisma client after schema changes:

```bash
pnpm --filter=identity-service exec prisma generate
```

Run migrations:

```bash
pnpm --filter=identity-service exec prisma migrate dev
```

## API Endpoints

| Method | Path                       | Description                          |
| ------ | -------------------------- | ------------------------------------ |
| POST   | `/auth/register`           | Request registration (sends OTP)     |
| POST   | `/auth/verify-otp`         | Verify OTP and complete registration |
| POST   | `/auth/login`              | Authenticate user                    |
| POST   | `/auth/refresh`            | Refresh access token                 |
| POST   | `/auth/logout`             | Invalidate refresh token             |
| POST   | `/auth/forgot-password`    | Request password reset               |
| POST   | `/auth/reset-password`     | Reset password with token            |
