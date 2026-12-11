TASK: Redesign identity-service's data model and tighten the service for
production. Fewer tables, fewer fields, less code, same public behavior.
Follow AGENTS.md. Prefer the simplest solution, and delete rather than wrap.
The database is fresh (neondb, not deployed, no data to keep), so
rewriting the baseline migration is allowed.

CONTEXT

- Public API stays the same except where noted below: every public route,
  request/response shape and every event consumed by other services
  (email.verification.otp.sent, password.reset.requested, user.registered,
  user.deleted, user.restored) keep their names and payloads.
  `UserResponseDTO` no longer includes `sellerProfile` (intentional public
  contract change — see the route before/after list in this change set).
- Out of scope: the 30/60-day delete/restore rules and central DLQ storage
  (next task). The new schema must make them easy to add.
- Never push. Destructive actions need my approval first (migrate reset,
  deleting migrations, dropping tables). Never touch auth_db or user_db.

PHASE 0 — Check state

- Run git status. If the previous identity cleanup has uncommitted or failing
  work, tell me and wait. The build must be green before starting.

PHASE 1 — Design report (NO code changes). Wait for my approval after this.

1. For every model and field in schema.prisma, grep the routes, DTOs,
   services and repositories and report whether it is used. Mark each as
   KEEP, REMOVE (unused), or DERIVE (computable from other fields), with
   evidence.
2. Propose the full final schema.prisma. Decisions to make, with my default
   in brackets:
   a. Merge Credential into User: one `users` table with passwordHash,
   failedLoginAttempts, lockedUntil, lastLogin, plus email and role[] once.
   Use Prisma `omit` so passwordHash is never returned by default. [merge]
   b. Remove User.version (dead after the merge). [remove]
   c. Deletion state: keep deletedAt and deletedBy only. Drop isActive,
   deletionType, canReactivate; derive them. [simplify]
   d. Move firstName, lastName, phone, avatar from the three profile tables
   onto User; keep only role-specific data in the profile tables; drop
   AdminProfile if empty. [propose; if the change touches response
   shapes, explain how the DTO keeps them identical]
   e. Remove CustomerStats (order-domain data). [remove]
   f. Prune CustomerProfile to fields actually used (e.g. referralCode,
   locale, timezone, signupSource, termsVersion). [prune]
   g. Remove isBlocked/blockedAt/blockReason/blockedUntil if nothing uses
   them. [report usage]
   h. Remove duplicate indexes (unique already indexes) and the btree index
   on the role array. Add only indexes backed by a real query. [do]
   i. AdminInvite: `EXPIRED` removed from `AdminInviteStatus`; expiry is
   derived from `expiresAt` (validate/accept reject past-expiry invites as
   `INVALID`); `markExpired` deleted. Table kept — invites are the audit
   trail. [done]
   j. IdempotencyRecord: if used, move to Redis (SET NX with TTL); if
   unused, delete. [report usage]
   k. PasswordReset table: delete and move to Redis (Phase 4). [move]
3. Report the migration plan (replace the baseline, with the exact commands,
   and a check that DATABASE_URL points at neondb and nowhere else).
4. Report BEFORE metrics: models, fields, indexes, source line count, and
   dependency count.
   Use your advisor to critique the design before reporting.

PHASE 2 — Schema and migration (after approval)

- Apply the approved schema and one baseline migration. Show me the migrate
  reset command and the target database name before running it, and wait for
  my approval.
- Prisma `omit` configured so passwordHash is excluded by default and only
  selected explicitly in login and password-change code.
- Normalize email (trim and lowercase) at the Zod boundary so uniqueness
  holds regardless of case.

PHASE 3 — Code

- One user repository. Registration inserts a single user row (plus profile
  and outbox event) in one transaction. Delete credential repository code,
  duplicate lookups, and mappers that existed only to join the two tables.
- Deleted/active state comes from one helper that reads deletedAt.
- JWT payload and response shapes unchanged.

PHASE 4 — Password reset in Redis

- Delete the PasswordReset model and its code.
- forgot-password: generate a 32-byte random token. Store
  `identity:pwreset:<sha256(token)>` → userId with a 30-minute TTL, and
  `identity:pwreset:user:<userId>` → the same hash (replacing any previous
  one, which invalidates the older link). Always return the same generic
  response whether or not the email exists, and keep response timing similar.
  Publish the existing password.reset.requested event through the outbox.
- reset-password: hash the incoming token and consume it atomically with
  GETDEL. Reject if missing. Update the password, revoke ALL of the user's
  refresh token families, write an audit log entry, and delete the user key.
- Rate limit both routes (existing limiter). Zod-validate everything.

PHASE 5 — Redis keys and cache

- Rename all key prefixes from auth:/user: to `identity:` per AGENTS.md
  (`<service>:<purpose>:<id>`). Sessions are already invalid with the fresh
  DB, so this is safe. Update every reader and writer in one commit and show
  the old-to-new mapping.
- Remove the user read cache (cacheManager, user cache keys, invalidation
  calls) unless you can show a measured need. If you remove it, delete its
  circuit breaker too if nothing else uses it.

PHASE 6 — Hardening (only what is missing)

- Dummy bcrypt compare when the email does not exist, so login timing and
  responses do not reveal accounts. Check bcrypt cost (12 is fine).
- Login lockout is one atomic increment inside a transaction.
- Revoke all refresh families on password change and password reset.
- Admin list endpoints are paginated with a max page size.
- Outbox retention: add a small cleanup to the shared outbox engine in
  packages/kafka that deletes COMPLETED rows older than 7 days, running about
  hourly. Keep it minimal and show me the diff before committing, since it
  touches a shared package.
- Confirm no secrets or PII in logs, and that the Prisma pool max is 10
  (`DB_POOL_MAX`).

PHASE 7 — Tests and finish

- Update the existing Vitest tests and add short tests for: password reset
  token is single-use and expires, a new reset request invalidates the old
  token, reset revokes sessions, registration creates a single user row
  through the transaction client, and email normalization. About 10 more
  tests at most, mocked, no Docker.
- Build and typecheck the whole repo. Show BEFORE vs AFTER (models, fields,
  indexes, lines, dependencies). Show the public route list and consumed event
  contracts are unchanged.
- Update README, AGENTS.md, and the identity ADR where they mention removed
  tables.

RULES

- Stop and wait after Phase 1 and before the migrate reset in Phase 2.
- One Conventional Commit per logical change, scope `identity` (or `kafka` for
  the retention change), human authorship only, every commit builds.
- camelCase files, no console.log, no empty catches, no bare any. No new
  dependencies. Do not push.
- If you think something should be done differently than described here,
  say so in Phase 1 instead of silently changing the plan.
