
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
