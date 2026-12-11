
## Step: SUPER_ADMIN bootstrap on identity-service (completed)

### Summary
- Merged auth-service → identity-service (single DB/schema).
- Two-phase SUPER_ADMIN bootstrap implemented in `services/identity-service/src/bootstrap/superAdmin.ts`.
- user-service exposes `/admins/super-admin-profile` provisioning route (same provisioning function, role SUPER_ADMIN).
- api-gateway blocks `/admins/super-admin-profile` in internal-only list.
- Env vars optional in config; validated inside bootstrap only when needed.
- ADR 0008 present; .env.example updated.

### Partial-failure states
1. Credential created, profile call fails: credential retained; retry re-runs profile call with same id (idempotent by id in provisionAccount). Audit log written after profile success.
2. Credential + profile created, audit fails: audit is last; retry re-runs full createSuperAdmin which detects existing SUPER_ADMIN credential and ensures profile (idempotent), then writes audit.
3. Race: unique-violation on credential create → re-check; if SUPER_ADMIN exists, ensure profile and return success.
4. Email belongs to non-SUPER_ADMIN credential → abort, no modification.

### Verification
- tsc --noEmit clean (identity-service, user-service).
- pnpm run check-types and pnpm run build pass.
- No real Postgres available → DB-backed tests not run (written, NOT run).
## Step: Merge user-service into identity-service (completed)

### Summary
- Removed `services/user-service` entirely; identity-service is now the sole owner of auth + user state.
- Removed `USER_SERVICE_URL` from api-gateway config/.env.example/README and `/user-service` proxy mount (and unused internalOnly import).
- Removed `user_service_url` from identity-service config and `.env.example`.
- Updated cache key prefix and dead-letter consumer group to `identity-service`; updated actor/display names.

### Verification
- tsc --noEmit clean (identity-service, api-gateway).
- pnpm run check-types and pnpm run build pass.

## Neon PostgreSQL migration + event-triggered outbox (2026-12-08)

### Changes
- Runtime DB is Neon `neondb`; services use the pooled `DATABASE_URL`. Prisma CLI prefers `DIRECT_DATABASE_URL` and falls back to `DATABASE_URL` with a warning when it is absent.
- Prisma pool: `max = Number(DB_POOL_MAX) || 10`, `connectionTimeoutMillis = 12000` (fail fast), `idleTimeoutMillis = 30000`.
- Removed raw `e.params` from slow-query logs (PII/credential hygiene) in identity and notification.
- Outbox delivery replaced the 5s interval poller with an event-triggered drain (ADR 0009, supersedes ADR 0001):
  - `triggerOutbox()` after a committed transaction that wrote an outbox row (identity-service call sites).
  - Startup drain, plus a fallback sweep every `OUTBOX_SWEEP_INTERVAL_MS` (default 20 min).
  - Single-run guard: a trigger during a drain requests one extra pass.
  - Drain-level exponential backoff capped at the sweep interval; rows are marked COMPLETED only after Kafka acknowledges.
- notification-service is consumer-only; it has no outbox table and does not start a poller.
- Applied pending migrations: identity `20261106104452_init`; notification `20260813160027_init` and `20260823220000_drop_dead_letter_queue`.

### Verification
- `pnpm run check-types`: PASS (10/10 tasks).
- `pnpm run build`: PASS (12/12 tasks).
- packages/kafka Vitest: PASS (33 tests / 6 files), including Kafka down→recovery, restart backlog, trigger-during-drain, and sweep-catches-missed-trigger.
- identity-service Vitest: PASS (8 tests / 5 files).
- identity startup reaches DB/Redis/Kafka and the outbox drain; it stops only because no SUPER_ADMIN exists and bootstrap env vars are unset (expected on a fresh DB).
- notification-service startup and graceful shutdown PASS.

### Remaining
- Health endpoints were verified DB-free; do not add DB probes.
- Seed a SUPER_ADMIN via env before starting identity-service in this fresh environment.
- The JWT env variable names in `services/identity-service/.env.example` are owned by the social-login migration.
