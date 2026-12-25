# Identity Service

Identity microservice (authentication, users, roles, admin operations,
shipping addresses, central DLQ storage) for the Nexus Commerce platform.

Account rules: [`docs/identity-rules.md`](docs/identity-rules.md). Schema:
`prisma/schema.prisma`. Database backstops Prisma cannot express:
`prisma/constraints.sql` (apply after migrations; it is idempotent).

## Responsibilities

- Account registration and login for customers, sellers and invite-only admins
- JWT sessions with rotating refresh token families in Redis
- Email verification OTPs, password reset, soft delete and restore
- Role management (`CUSTOMER`, `SELLER`, `ADMIN`, `SUPER_ADMIN`) and
  `become-seller`
- Shipping address CRUD (`/users/me/addresses`, max 10 per user)
- Account suspension/reinstatement, admin invites, account moderation
- Signed internal account-status endpoint (`/internal/users/:id/status`) used by
  other services for fresh verification/suspension/deletion checks
- Outbox domain events (`user.registered`, `user.seller.role.attached`,
  `user.suspended`, `user.reinstated`, `user.deleted`, `user.restored`) and
  central DLQ storage/redrive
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

| Variable                    | Description                                    |
| --------------------------- | ---------------------------------------------- |
| `DATABASE_URL`              | Neon pooled PostgreSQL URL (runtime)           |
| `DIRECT_DATABASE_URL`       | Neon direct URL (Prisma CLI only)              |
| `DB_POOL_MAX`               | Prisma pool size (default 10)                  |
| `OUTBOX_SWEEP_INTERVAL_MS`  | Fallback outbox sweep (default 20m)            |
| `REDIS_DATABASE_URL`        | Redis connection string                        |
| `ACCESS_TOKEN_SECRET`       | Secret for access tokens                       |
| `REFRESH_TOKEN_SECRET`      | Secret for refresh tokens                      |
| `PASSWORD_RESET_TOKEN_SECRET` | Secret for password reset tokens             |
| `INTERNAL_SERVICE_SECRET`   | Shared HMAC secret for internal service calls  |
| `BCRYPT_SALT_ROUND`         | Bcrypt cost factor (default 12)                |
| `KAFKA_BROKER`              | Kafka broker address                           |
| `KAFKA_USERNAME` / `KAFKA_PASSWORD` | Kafka credentials                      |
| `SUPER_ADMIN_*`             | One-time bootstrap super admin credentials     |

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

Run migrations, then optional integrity constraints:

```bash
pnpm --filter=identity-service exec prisma migrate deploy
psql "$DIRECT_DATABASE_URL" -f prisma/constraints.sql
```

## API Endpoints (mounted at `/api/v1`)

| Method | Path | Description |
| ------ | ---- | ----------- |
| POST | `/customers/refresh-token` | Rotate a customer-web refresh token (returns tokens in JSON body) |
| POST | `/customers/logout` | Revoke a customer-web refresh family |
| POST | `/sellers/refresh-token` | Rotate a seller refresh cookie |
| POST | `/sellers/logout` | Revoke a seller refresh family and clear seller cookies |
| POST | `/admins/refresh-token` | Rotate an admin refresh cookie |
| POST | `/admins/logout` | Revoke an admin refresh family and clear admin cookies |
| POST | `/auth/forgot-password` | Request a password reset token |
| POST | `/auth/reset-password` | Reset password with token (also verifies email, revokes sessions) |
| POST | `/auth/restore/request` | Request a restore OTP for a self-deleted account |
| POST | `/auth/restore/verify` | Verify restore OTP and restore the account |
| POST | `/customers/register` | Customer sign-up (terms required, sends verification OTP) |
| POST | `/customers/login` | Customer-web login |
| POST | `/customers/me/become-seller` | Add `SELLER` role (seller-terms checkbox required) |
| POST | `/sellers/register` | Seller sign-up (`[CUSTOMER, SELLER]`, sends verification OTP) |
| POST | `/sellers/login` | Seller dashboard login |
| POST | `/admins/login` | Admin dashboard login |
| POST | `/admins/invites` | Create admin invite (`SUPER_ADMIN`) |
| GET | `/admins/invites/:token` | Check invite validity |
| POST | `/admins/invites/:token/accept` | Accept invite and create admin account |
| GET | `/users/me` | Current account profile |
| DELETE | `/users/me` | Self-delete account (soft delete, revokes sessions) |
| POST | `/users/me/email/verify` | Verify email with OTP |
| POST | `/users/me/email/resend` | Resend verification OTP |
| GET/POST | `/users/me/addresses` | List/create shipping addresses |
| GET/PATCH/DELETE | `/users/me/addresses/:id` | Read/update/delete an owned address |
| POST | `/users/:id/suspend` | Suspend an account (admin, reason required) |
| POST | `/users/:id/reinstate` | Reinstate a suspended account (admin) |
| POST | `/users/:id/restore` | Restore a deleted account within the admin window |
| GET | `/users/:id` | Admin account lookup |
| DELETE | `/users/:id` | Admin soft delete |
| DELETE | `/users/:id/hard` | Permanent anonymization (`SUPER_ADMIN`) |
| GET | `/internal/users/:id/status` | HMAC-signed account status + default address snapshot |
| GET | `/dead-letters` | List dead-letter events (admin) |
| POST | `/dead-letters/:id/redrive` | Manually redrive a dead-letter event (admin) |

Internal calls require `x-internal-signature` / `x-internal-timestamp` headers:
`HMAC-SHA256(INTERNAL_SERVICE_SECRET, "<METHOD>:<path>:<unix-ms>:<JSON body>")`
with a 5-minute absolute timestamp window.

## Public reachability and client IP

Identity-service must never be publicly reachable. It trusts the gateway's
canonical `X-Forwarded-For` for rate limiting and the presence of its cookies
for Origin checks. Run production traffic only through `api-gateway`; keep the
service on a private network or restrict reachability to the gateway.

Browser cookies are `httpOnly`, `secure` in production, `path=/`, host-only
(no `Domain`), and `SameSite=Lax` (all browser traffic uses same-origin
`/api/*` rewrites). Cookie names are derived from the matched route/surface:
`customer_access`/`customer_refresh` (set by the Next.js server, not by
identity-service), `seller_access`/`seller_refresh`, and
`admin_access`/`admin_refresh`. Refresh tokens carry `aud` and `surface` for
their surface and store the same field in the Redis refresh-family record; a
token for one surface is rejected on another surface's refresh/logout route.
Client `X-Client-Type` headers never choose cookie names or token delivery.
