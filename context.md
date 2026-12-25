# Handoff context — Nexus frontend auth (per-surface session audit)

## Last task (2026-12-25)

Audit Nexus frontend auth against seven requirements: per-surface cookie names
chosen server-side from the route, surface binding of refresh tokens, cookie
attributes, gateway `Cache-Control: no-store`, dashboard `vercel.json` rewrite
plus rewrite-caching header, real client IP behind Vercel without trusting
non-Vercel headers, and customer-web's `customer_access`/`customer_refresh`
cookies handled by its Next.js server. Report what existed, change only what
was missing, preserve the existing refresh/logout contract, and verify a
concurrent seller (`:5173`) and admin (`:5174`) session through refresh and
logout. No other refactoring; ask before dependency upgrades/destructive ops;
leave work uncommitted.

## Status: implementation complete (including recheck)

All seven requirements are implemented and verified. A recheck found two
remaining gaps — refresh tokens did not carry a surface-specific `aud`, and
gateway rate-limit `429` responses were cacheable — and both are now fixed and
tested. There are no known code gaps or failing targeted checks. Remaining
items are optional deployment or browser-level evidence work, not unfinished
requirements.

## Completed

1. **Per-surface cookie names (done).** Identity-service derives the surface
   from the matched route (`/customers/*`, `/sellers/*`, `/admins/*`), never
   from `X-Client-Type`. Cookie names are `customer_access`/`customer_refresh`,
   `seller_access`/`seller_refresh`, and
   `admin_access`/`admin_refresh`. Set, refresh, and logout/clear use the same
   names, path, and options: `httpOnly`, `SameSite=Lax`, `Path=/`, production
   `Secure`, no `Domain`. Dashboards clear only their own cookies; customer-web
   clears its own server-side cookies.
2. **Surface binding (done).** Refresh tokens carry `aud` = the surface (for
   example `seller-web`), a `surface` claim, and a matching Redis
   refresh-family record. `generateToken` signs refresh tokens with the
   surface audience, and `refreshToken` verifies them with that audience before
   checking the JWT/Redis surface and rotating. `revokeRefreshToken` only
   revokes a matching-surface family. The service-kit access middleware
   requires the access cookie name/token surface to match. Verified: seller
   refresh token on admin route returns 401, and vice versa; a rotated refresh
   token verifies with its surface audience and fails with the shared audience.
3. **Cookie attributes (done).** Identity cookies and customer cookies use the
   same attributes for set/refresh/logout. Customer-web's Next.js server owns
   and clears the customer cookies; identity never sets them for the
   body-delivery customer surface. Identity logout skips `Set-Cookie` clearing
   when `tokenDelivery === "body"` so the BFF remains the single cookie owner.
4. **Gateway no-store (done).** `api-gateway` stamps
   `Cache-Control: no-store` on identity-service responses, responses with
   `Set-Cookie`, authenticated bearer requests, and auth-cookie/session
   requests, including rate-limit `429` responses. Regression tests cover
   login, seller cookies, bearer, and public responses; a live 201st request
   returned `429` with `Cache-Control: no-store`.
5. **Vercel configs (done).** `apps/seller-web/vercel.json` and
   `apps/admin-web/vercel.json` rewrite `/api/:path*` before the SPA fallback
   and send `x-vercel-enable-rewrite-caching: 0` for `/api/:path*`.
6. **Trusted client IP (done).** The gateway accepts only short-lived
   HMAC-signed client-IP headers and falls back to the TCP peer address; it
   never trusts arbitrary `X-Forwarded-For`, `X-Real-IP`, or
   `X-Vercel-Forwarded-For`. Dashboard/customer proxies trust Vercel platform
   IP headers only when `VERCEL=1` (or explicit test override), otherwise use
   the socket address. Vite dev proxies strip forwarding headers and sign the
   socket IP. Rate limiting keys only on the resolved `clientIp`.
7. **Customer-web (done).** `customer-web` uses `customer_access` /
   `customer_refresh`, set and cleared by its Next.js server with matching
   options. Login/register/refresh/logout use `/customers/*` routes, tokens
   never reach browser JavaScript, and customer refresh tokens are surface-bound
   like all others.

Supporting changes: surface-scoped refresh/logout routes; shared `/auth` keeps
only non-session flows; updated `packages/contracts`,
`@nexus/service-kit`, `@nexus/auth-client`, customer-web cookies/actions/proxy,
gateway proxy/IP/rate-limiter, and affected tests. Cleanup applied after the
first verification: identity logout no longer clears cookies for
`tokenDelivery === "body"`, gateway rate-limit logging/keying uses the canonical
IP, gateway proxies forward only the canonical IP, refresh tokens are signed
with `aud` = surface and verified against it, and gateway rate-limit responses
carry `no-store`.

## Verification evidence

- Live concurrent seller/admin HTTP test through dev proxies
  (`/tmp/opencode/verifyConcurrent.mjs`) after the final changes: seller
  register 201 with only `seller_*` cookies; admin login 200 with only
  `admin_*`; both `/users/me` 200; both refreshes 200 with only their own
  cookies; cross-surface refresh 401; seller logout 200 clears only seller
  cookies; seller `/users/me` 401; admin `/users/me` and admin refresh still
  200 after seller logout; admin logout clears only admin cookies; admin
  `/users/me` 401. Output ended with `CONCURRENT AUTH VERIFICATION PASSED`.
  A first re-run hit a 429 from the gateway's 60-second rate-limit window; the
  rerun after the window reset passed.
- Cross-surface logout check: a seller refresh token presented to the admin
  logout route with no admin cookie did not revoke the seller family (seller
  `/users/me` still 200), and an admin refresh token presented to the seller
  logout route with no seller cookie did not revoke the admin family (admin
  `/users/me` still 200). Normal seller then admin logout cleared only their
  own cookies and left the other session valid until its own logout. A unit
  test covers the same mismatch in `revokeRefreshToken`.
- Gateway `429` check: after the rate-limit window filled, the final response
  was `429` with `Cache-Control: no-store`.
- Customer surface check through the gateway: register 201 with zero
  `Set-Cookie` headers (customer-web owns its cookies); refresh 200 with zero
  `Set-Cookie` headers; the rotated refresh token decodes with
  `aud`/`surface` = `customer-web`; a second refresh 200; logout 200; reusing
  the logged-out refresh token returns 401.
- Tests after the final edits: identity-service 27 files/147 tests
  (including the new refresh `aud`/surface and cross-surface logout tests),
  service-kit 12/41, auth-client 3/16, customer-web 1/12, api-gateway 4/4,
  contracts 23, order-service 8 files/42 tests passed (2 skipped, 1 suite
  skipped).
- Typechecks passed for `@nexus/contracts`, `@nexus/service-kit`,
  `@nexus/auth-client`, `customer-web`, `seller-web`, and `admin-web`.
  Production builds passed for `identity-service`, `api-gateway`,
  `customer-web`, `seller-web`, and `admin-web`.
- Documentation updated: `docs/frontend-auth-deployment.md`,
  `docs/storefront-auth.md`,
  `docs/adr/0012-three-surface-frontends.md` (amendment), `docs/backlog.md`,
  root/service/app READMEs, `TODO.md`, and this file. Stale global
  `accessToken`/`refreshToken` and `/auth/refresh-token`/`/auth/logout`
  references were replaced except where intentionally historical (ADR 0012
  amendment context).

## Remaining / optional

- Commit the work if requested. Everything is currently uncommitted.
- Production deployment and environment checks remain: `ALLOWED_ORIGINS`,
  per-surface `*_CLIENT_URL`, `CLIENT_IP_HMAC_SECRET` consistency,
  `TRUST_PROXY`/edge topology, and gateway no-store verification in the real
  edge topology.
- Optional browser-level E2E capture for this audit. The concurrent HTTP check
  through the real dev proxies passed; a separate Playwright/Chromium recording
  was not captured for this specific audit.
- Full repository matrix: catalog-service tests are blocked by the missing host
  `libcrypto.so.3` for `mongodb-memory-server` (environment-only).
- `TODO.md` keeps the original task prompt plus a short status/recheck note;
  this file is the current handoff.