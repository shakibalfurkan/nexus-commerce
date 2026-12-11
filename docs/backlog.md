# Backlog

Deferred findings from the identity-service auth audit (2026-12-10) and the
follow-up hardening pass (2026-12-11). That pass fixed: the 10s refresh-reuse
grace window (409 without revoking), the 30-day absolute session lifetime,
email trim/lowercase at every auth schema, per-email login rate limiting,
lockout checks before bcrypt, the 72-byte password cap, JWT `iss`/`aud`,
`clearCookie` parity with `setCookie`, and `Cache-Control: no-store` on
token-bearing responses. Everything below remains intentionally out of scope.

## Security hardening

- **Registration enumerates emails.** `POST /customers/register` and
  `/sellers/register` return `"Email already in use"` (`modules/auth/auth.service.ts:250`).
  Login is enumeration-safe, but registration is not. Consider a neutral
  response plus an out-of-band "account exists" email.
- **Customer-web tokens are not HttpOnly.** `clientType === "customer-web"`
  receives `accessToken` and `refreshToken` in the JSON body
  (`utils/sendSessionResponse.ts:34-36`). Only seller/admin get cookies. If the
  storefront ever exposes those tokens to client JS, they are XSS-extractable.
- **`SameSite=None` in production.** Cross-site dashboards force this
  (`utils/cookieHandler.ts:16`). The new `requireTrustedOrigin` middleware now
  blocks unsafe cookie-authenticated requests from unknown origins, but a BFF /
  same-site proxy would remove the need for `None` entirely.
- **Rate limiter does not fail open as documented.** On Redis errors it falls
  back to an in-memory store (`middlewares/rateLimiter.ts:74-105`), which can
  still reject traffic on the instance that saw the failure. AGENTS.md calls
  for failing open.
- **Gateway is a blind proxy.** `services/api-gateway/src/middlewares/proxy.ts:65-67`
  verifies nothing; `middlewares/verifyInternalCall.ts` exists but is mounted
  nowhere. Today only identity-service routes are protected, but the planned
  cross-service HMAC boundary is not enforced.
- **Refresh does not check `lockedUntil`.** Login now rejects a locked account
  before bcrypt (`modules/auth/auth.service.ts:154`), but a refresh token issued
  before the lock still rotates. Decide whether account lockout should also
  stop refresh for the lock duration.
- **Access-token cookie outlives the token.** `ACCESS_TOKEN_MAX_AGE_MS` is one
  hour (`constant/session.ts:5`) while the JWT defaults to 15 minutes; the
  cookie is stale but harmless. Align the max-age with the token TTL.
- **Plaintext OTP still leaves the service.** The stored OTP is now HMAC-hashed,
  but the email payload carries the plaintext OTP through the outbox
  (`modules/auth/auth.service.ts:233`), so it can persist in outbox/DLQ rows.
  Consider a dedicated, short-retention notification path.
- **Delete revocation is post-commit.** `revokeAllRefreshTokens` runs after the
  Prisma transaction (`modules/users/user.service.ts:65,90`). If Redis is down,
  the delete succeeds and sessions stay live until TTL. A durable retry or
  revocation marker would close that window.
- **Origin check relies on `Origin` only.** `requireTrustedOrigin` rejects
  cookie-authenticated unsafe requests with a missing or unknown `Origin`.
  Adding a `Sec-Fetch-Site` cross-check would harden non-browser clients.

## Test and input-quality gaps

- **Email uniqueness is only app-enforced for case.** Schemas now trim and
  lowercase every email, and a 2026-12-11 check found 1 user with no
  case-variant duplicates and no non-normalized addresses. The `users.email`
  unique index is still case-sensitive, so a direct DB write or a future code
  path that skips validation could insert `Foo@…` alongside `foo@…`. Consider
  a `lower(email)` unique index or `citext` if the migration cost is acceptable.
- **No coverage yet for:** the gateway/HMAC boundary, JWT algorithm pinning
  beyond the issuer/audience test, and OTP attempt-limit behaviour beyond the
  existing hashing tests.
- **Some tests assert mock calls, not behaviour** (`tests/idor.test.ts`,
  `tests/handleLogin.test.ts`). They would pass even if the underlying guard
  regressed.

## Cleanup

- Stale dead comment in `modules/auth/auth.service.ts:212`
  (`// (dead account-state checks removed; derived from deletedAt)`).
- `DIRECT_DATABASE_URL` is listed in `.env.example` but is CLI/migration-only;
  the runtime config never reads it.
- `revokeAllRefreshTokens` uses `SCAN` + `DEL` across a user's families. Fine at
  current scale; revisit if a credential can hold very many families.
