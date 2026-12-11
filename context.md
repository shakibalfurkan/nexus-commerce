## Step: identity-service data model redesign (in progress)

### Current objective
Redesign identity-service data model and tighten service for production: fewer tables/fields/code, same public behavior. Follow TODO.md phases. Database is fresh `neondb`; baseline migration replaced.

### Completed
- Phase 0: git status checked; build/typecheck baseline established.
- Phase 1: design report completed and advisor critiqued (previous session).
- Phase 2: schema + migration applied:
  - `services/identity-service/prisma/schema.prisma` merged Credential into User.
  - Baseline migration `20261106104452_init` applied to `neondb`.
  - Prisma global omit `passwordHash`; pool max 10 (`DB_POOL_MAX`).
  - Email normalization at Zod boundary (`trim().toLowerCase()` before email validation).
- Phase 3: code migration mostly complete:
  - `repositories/user.ts` rewritten for merged User.
  - `modules/users/user.dto.ts` derives isActive/isBlocked/isDeleted/blockedUntil from `deletedAt`.
  - `bootstrap/superAdmin.ts` rewritten for merged User.
  - `modules/users/provisionAccount.ts` inserts single user row + profile + outbox in one transaction.
  - `modules/auth/auth.service.ts`: verifyCredentials uses `prisma.user` with `omit: { password: false }` + dummy bcrypt compare; completeLogin uses including-deleted lookup; registration updated.
  - `admin.service.ts`, `customer.service.ts` (becomeSeller) updated for merged User.
  - `utils/handleLogin.ts` uses `prisma.user`.
  - `repositories/credential.ts` deleted.
- Phase 4: password reset moved to Redis:
  - `requestPasswordReset` stores `identity:pwreset:<sha256(token)>` and `identity:pwreset:user:<userId>` with 30-minute TTL; replaces previous hash.
  - Always returns generic response with dummy bcrypt timing when email missing.
  - Publishes `password.reset.requested` through outbox.
  - `verifyPasswordReset` consumes token with `GETDEL`, validates user key, updates password, writes audit log, revokes all refresh families, deletes user key.
- Phase 5: Redis keys renamed `auth:`/`user:` → `identity:` across auth, OTP, refresh token, restore, rate limiter.
  - User read cache removed (`cache/` directory deleted; no imports remain).
  - Circuit breaker removed with cache.
- Phase 6 hardening:
  - Dummy bcrypt compare on unknown email in login.
  - Login lockout atomic increment inside transaction (`handleFailedLogin`).
  - Revoke all refresh families on password reset.
  - Admin/dead-letter pagination uses `parsePaginationParams` with max page size 100.
  - Outbox retention added to shared `packages/kafka`: deletes COMPLETED rows older than 7 days, roughly hourly.
  - Prisma pool max 10 (`DB_POOL_MAX`) confirmed.
  - Redis key audit performed; no obvious secrets/PII logged in touched code.
- Phase 7 partial:
  - Existing Vitest tests updated to merged User model.
  - Added tests:
    - `tests/passwordReset.test.ts` (single-use, expiry/missing, invalidation, session revocation) — 4 tests.
    - `tests/emailNormalization.test.ts` — 1 test.
    - `tests/registration.test.ts` updated for single transaction row.
    - `tests/handleLogin.test.ts` updated for `tx.user.update`.
  - Typecheck passes for whole repo (`pnpm run check-types` exit 0).
  - Identity tests pass: 8 tests across 5 files.

### In progress / remaining
- Update README/AGENTS/ADR wording where removed tables/key prefixes are mentioned (partially done: AGENTS and ADR 0007 updated; README still says merge in progress, acceptable).
- Run full repo build (`pnpm run build`) and inspect results.
- Possibly add tests for account restore single-use? TODO asks only ~10 tests; currently 8 total. Could add 1-2 more if needed, but likely sufficient.
- Final BEFORE/AFTER metrics (models, fields, indexes, lines, dependencies) and public route/event contract verification.
- Update context.md final completion note after build.

### Key files touched (this session)
- `services/identity-service/src/modules/users/provisionAccount.ts`
- `services/identity-service/src/modules/auth/auth.validation.ts`
- `services/identity-service/src/modules/users/profileFields.ts`
- `services/identity-service/src/utils/handleLogin.ts`
- `services/identity-service/tests/registration.test.ts`
- `services/identity-service/tests/handleLogin.test.ts`
- `services/identity-service/tests/passwordReset.test.ts`
- `services/identity-service/tests/emailNormalization.test.ts`
- `packages/kafka/src/types.ts`
- `packages/kafka/src/outboxPoller.ts`
- `AGENTS.md`
- `docs/adr/0007-account-deletion-restore.md`
- `context.md`

### Verification status
- `pnpm run check-types`: PASS (10/10 tasks).
- `services/identity-service` Vitest: PASS (8 tests).
- `packages/kafka` Vitest: PASS (29 tests).
- Full `pnpm run build`: not yet run in this session.

### Resume notes
- Do not push; destructive actions require approval.
- Database target must remain `neondb`.
- No new dependencies.
- Keep commits conventional, scope `identity` or `kafka`.
- If resuming, run full build and then finalize docs/metrics.


## Final completion (2026-11-06)

### Summary
Identity-service data model redesign and production tightening completed per TODO.md phases 0-7. Database target remains `neondb`; no destructive DB action performed in this session beyond already-applied baseline migration.

### BEFORE vs AFTER
- Models: 13 → 8 (-5: Credential, PasswordReset, IdempotencyRecord, AdminProfile, CustomerStats removed)
- Fields: 147 → 90 (-57)
- Index/unique directives: 25 → 7 (-18, removed duplicate indexes and role-array btree index)
- Source lines (identity-service src, excl. generated): 6219 → 5578 (-641)
- Dependencies: 19 runtime + 11 dev (unchanged; no new dependencies)

### Verification
- `pnpm run check-types`: PASS (10/10 tasks)
- `pnpm run build`: PASS (12/12 tasks)
- identity-service Vitest: PASS (8 tests / 5 files)
- packages/kafka Vitest: PASS (29 tests / 6 files)
- notification-service build: PASS

### Public API and events
- Public gateway prefix remains `/identity-service` → identity-service; route modules unchanged: `/auth`, `/customers`, `/sellers`, `/admins`, `/users`, `/dead-letters`.
- Event contracts unchanged names/payloads: `email.verification.otp.sent`, `password.reset.requested`, `user.registered`, `user.deleted`, `user.restored`.

### Cleanup performed
- Renamed stale auth-service/user-service references to identity-service in comments, docs, env templates, gateway config/proxy, event-contracts, notification-service.
- Updated AGENTS.md Redis key prefix, ADR 0007 keys, README project status to Done.
- Outbox retention in packages/kafka unchanged and verified.

### Remaining (intentionally out of scope)
- Out of scope per TODO: 30/60-day delete/restore rules and central DLQ storage (next task). Schema retains deletedAt/deletedBy to make them easy to add.
- No push performed.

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
