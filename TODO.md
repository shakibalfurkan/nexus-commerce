# Nexus Frontend Auth — Execution Plan (Phases 0–6)

Canonical plan and execution log. `docs/frontend-auth-deployment.md` holds
deployment prerequisites and `context.md` is the current handoff. This file
tracks execution; after every completed phase, update it and `context.md`.

## Locked decisions

- **Three separate apps/surfaces:** `customer-web` (Next.js), `seller-web`
  (Vite, `seller-web`), `admin-web` (Vite, `admin-web`). Admin never shares an
  origin or bundle with seller.
- **Dashboard token model (Option A):** seller/admin keep **both** access and
  refresh tokens in `httpOnly` cookies issued by identity-service through
  same-origin `/api/*` rewrites. Zustand stores session status and UI/session
  metadata only — never an access token. Axios uses same-origin cookies.
- **Cookie isolation:** per-surface cookie names derived by the server from the
  matched route: `customer_access`/`customer_refresh` (set/cleared only by the
  Next.js server), `seller_access`/`seller_refresh`, and
  `admin_access`/`admin_refresh`. Client headers never choose cookie names or
  token delivery. Refresh tokens are surface-bound in the JWT `aud` and
  `surface` claims and the Redis family record. Distinct origins remain
  (`http://localhost:3000`, `http://seller.localhost:5173`,
  `http://admin.localhost:5174`; production uses separate origins/hostnames).
- **Cookie attributes:** `httpOnly`, `path=/`, `secure` in production, cookie
  `maxAge` aligned with token lifetime, and **`SameSite=Lax` in production**
  because every browser flow uses same-origin rewrites.
- **Customer-web token model:** tokens never reach browser JavaScript. Next.js
  calls `/customers/*`, receives tokens only in the JSON body, and stores them
  in its own `httpOnly` `customer_access`/`customer_refresh` cookies. Identity
  never sets customer cookies.
- **Trusted client IP:** gateway accepts client IP only from a short-lived
  HMAC-signed header from a trusted app/BFF; invalid/absent signatures fall back
  to the TCP peer address, never to arbitrary forwarding headers. Vercel-hosted
  frontend handlers trust platform IP headers only when `VERCEL=1`; non-Vercel
  requests fall back to the socket address. Downstream services consume only
  gateway-set canonical `X-Forwarded-For`.
- **Shared frontend packages:** `packages/contracts` (Zod schemas, path
  constants, response/error parsing) for all three; `packages/auth-client`
  (axios client, refresh, session store, route guard) only for the two
  dashboards. Do not add `auth-client` until seller/admin duplication starts;
  reusing/extending `packages/api-client` is preferred if it avoids a second
  HTTP stack.
- **Forms/UI:** react-hook-form + Zod (`zodResolver`), TanStack Query v5, axios,
  Zustand only where needed, URL search params for filters/tabs/pages,
  Shadcn/ui from `packages/ui`.
- **Error envelope contract:** backend errors have
  `{ success: false, message, errorType, errors: [{ field, message, code? }] }`.
  Business codes (`EMAIL_NOT_VERIFIED`, `NO_SELLER_ROLE`, `ACCOUNT_DELETED`,
  `INVITE_EXPIRED`, etc.) arrive in `errors[0].field`, `errors[0].code`, or
  `message` depending on the endpoint. Parse centrally in
  `packages/contracts`; never scatter status/message checks.

## Canonical API paths

Gateway prefix is `/identity-service`, service routes are mounted under
`/api/v1`. App rewrites strip the browser-facing `/api` prefix.

| Purpose                 | Method + path (after `/api`)                                 |
| ----------------------- | ------------------------------------------------------------ |
| Customer login          | `POST /identity-service/api/v1/customers/login`              |
| Customer register       | `POST /identity-service/api/v1/customers/register`           |
| Seller login            | `POST /identity-service/api/v1/sellers/login`                |
| Seller register         | `POST /identity-service/api/v1/sellers/register`             |
| Admin login             | `POST /identity-service/api/v1/admins/login`                 |
| Current user            | `GET /identity-service/api/v1/users/me`                      |
| Customer refresh        | `POST /identity-service/api/v1/customers/refresh-token`      |
| Customer logout         | `POST /identity-service/api/v1/customers/logout`             |
| Seller refresh          | `POST /identity-service/api/v1/sellers/refresh-token`        |
| Seller logout           | `POST /identity-service/api/v1/sellers/logout`               |
| Admin refresh           | `POST /identity-service/api/v1/admins/refresh-token`         |
| Admin logout            | `POST /identity-service/api/v1/admins/logout`                |
| Verify email OTP        | `POST /identity-service/api/v1/users/me/email/verify`        |
| Resend email OTP        | `POST /identity-service/api/v1/users/me/email/resend`        |
| Forgot password         | `POST /identity-service/api/v1/auth/forgot-password`         |
| Reset password          | `POST /identity-service/api/v1/auth/reset-password`          |
| Request account restore | `POST /identity-service/api/v1/auth/restore/request`         |
| Verify account restore  | `POST /identity-service/api/v1/auth/restore/verify`          |
| Become seller           | `POST /identity-service/api/v1/customers/me/become-seller`   |
| Validate admin invite   | `GET /identity-service/api/v1/admins/invites/:token`         |
| Accept admin invite     | `POST /identity-service/api/v1/admins/invites/:token/accept` |
| Create admin invite     | `POST /identity-service/api/v1/admins/invites`               |

Login/register routes carry their surface in the path (`/customers`, `/sellers`,
`/admins`); `X-Client-Type` is only a consistency check. Refresh/logout routes
use the same surface prefixes, and the server derives cookie names and token
surface binding from the matched route, never from a client header. Refresh
accepts the refresh cookie or `{ refreshToken }` for the SSR storefront BFF.

---

## Phase 0 — Backend and deployment prerequisites

Status: **complete** (see `context.md` for evidence and handoff)

- [x] Identity-service cookies: production `SameSite=Lax`, keep existing
      attributes; add cookie attribute tests.
- [x] Identity-service boundary validation: Zod schemas for refresh/logout
      bodies (optional `refreshToken`), `Cache-Control: no-store` on logout,
      tests.
- [x] `requireTrustedOrigin`: reject `Sec-Fetch-Site: cross-site` when
      cookie-authenticated, in addition to Origin allowlist; tests in
      service-kit and identity-service.
- [x] Gateway trusted client IP:
  - [x] Configurable `TRUST_PROXY` (default safe value, documented for Render
        one-edge-hop).
  - [x] Verify HMAC-signed `X-Nexus-Client-IP` + timestamp + signature from
        trusted apps/BFFs; reject invalid/expired values; strip internal signing
        headers before proxying.
  - [x] Proxy sets canonical `X-Forwarded-For` from resolved client IP.
  - [x] Env examples/README updated with secret and trust-proxy guidance.
  - [x] Unit + proxy integration tests for valid, invalid, expired, and spoofed
        forwarding headers.
- [x] Identity-service rate limiter client-IP extraction verified to consume
      only gateway-set canonical `X-Forwarded-For`; tests for spoof resistance.
- [x] Document production deployment requirements:
  - [x] Identity-service and other downstream services are not publicly
        reachable; only gateway is public.
  - [x] Frontend `/api/*` production rewrites/proxies preserve `Origin`,
        `Cookie`, `X-Client-Type`, `X-Request-ID`, and `Set-Cookie`.
  - [x] Deploy env origins match exactly across gateway/identity/all apps.
- [x] Decide/document dashboard production `/api/*` rewrite mechanism for
      Vercel or equivalent, including trusted client-IP forwarding
      (`docs/frontend-auth-deployment.md`; implementation lands with each app).
- [x] Implement backend behavior needed by become-seller flow:
      `become-seller` remains role-only; frontend refresh is non-fatal and
      authoritative roles come from `/users/me`.
- [x] Add/confirm backend tests: refresh 409 grace + 401 revocation, logout
      revocation, Origin rejection, wrong-role errors, trusted client IP.
- [x] Run relevant test suites and typechecks.

## Phase 1 — `packages/contracts`

Status: **complete**

- [x] Create `@nexus/contracts` with TS source export matching workspace
      conventions.
- [x] Zod schemas for every auth request in the screen list (register, login,
      OTP verify/resend, forgot/reset, restore request/verify, become seller,
      admin invite accept/create, profile/current user).
- [x] Inferred types (no `any`, no `FieldValues`).
- [x] Result type + normalized error parser from backend error envelope.
- [x] Canonical API path builders/constants (gateway prefix included).
- [x] Shared constants for `X-Client-Type` and surface values.
- [x] Tests for schemas and error-code mapping (EMAIL_NOT_VERIFIED, NO_SELLER_ROLE,
      ACCOUNT_DELETED, INVITE_EXPIRED, validation field errors).
- [x] Add `@nexus/contracts` to app dependencies and Next `transpilePackages`.

## Phase 2 — `customer-web` auth foundation

Status: **complete**

- [x] Server-only gateway client: no browser cookies forwarded; sends
      `X-Client-Type: customer-web` and tokens in body/Bearer only.
- [x] Cookie helpers: `httpOnly`, `path=/`, `sameSite=lax`, `secure` in
      production; access/refresh cookie names and maxAge settings.
- [x] Server Actions returning `Result<T>` (never throw): login, register,
      logout, OTP, reset, restore, become seller. Actions return user data only,
      never tokens.
- [x] `proxy.ts` refresh:
  - [x] refresh only when access token is near expiry and refresh cookie exists;
  - [x] skip static assets and public/static requests via matcher;
  - [x] promote cookies on both request and response;
  - [x] handle 409 by keeping cookies and continuing with still-valid access
        token; 401 clears cookies and redirects to login;
  - [x] no in-memory global refresh lock/map.
- [x] `getCurrentUser()` via `GET /users/me`, React `cache()`, no-store fetch.
- [x] BFF Route Handlers for browser reads: same-origin, no-store, no token
      leakage, explicit Origin check on mutating handlers.
- [x] Next auth route/cookie cache rules; logout clears cookies, query cache,
      and Next router cache; private pages dynamic/no-store.
- [x] Safe `?next=` validation (relative paths only; reject absolute,
      protocol-relative, backslash, encoded bypasses).
- [x] Open-redirect, refresh failure, and cache tests where practical.

## Phase 3 — `customer-web` screens

Status: **complete**

- [x] Sign-up form (one `name`, terms required, marketing optional) using
      react-hook-form + Zod; tokens set server-side immediately after register.
- [x] Login form with generic errors; handle ACCOUNT_DELETED -> restore flow,
      ACCOUNT_SUSPENDED, rate limits.
- [x] Email OTP verify + resend screens (works without token refresh).
- [x] Forgot + reset password screens; reset revokes all sessions -> clear local
      cookies/store and redirect to login.
- [x] Restore deleted account flow (request + OTP verify; then login).
- [x] Become seller flow (seller terms checkbox; non-fatal refresh; redirect to
      seller app `login?from=become-seller` via configured URL, never tokens).
- [x] Handle `403 EMAIL_NOT_VERIFIED` on checkout/shop creation by routing to
      OTP verification.
- [x] Loading skeletons matching content shape; submit button pending states;
      WCAG 2.2 AA; toasts for general errors.
- [x] Account deletion/restore affordances where applicable.

## Phase 4 — Seller dashboard (`seller-web`)

Status: **complete**

- [x] Implement auth in seller-web first (or extract from it when admin starts).
- [x] Axios client with same-origin cookies, `X-Client-Type: seller-web`,
      request/response interceptors.
- [x] Refresh logic: single-flight with `navigator.locks`, skip auth endpoints,
      409 retry/continue, only refresh 401 ends session, transient errors do
      not log out.
- [x] Zustand session store: status + metadata only (no token), no persist.
- [x] TanStack Query for `/users/me`; clear on logout/user switch.
- [x] Boot: refresh -> `/users/me` -> role guard; wrong role ends session and
      links customer to customer-web become-seller page.
- [x] Seller register, login, OTP verify/resend, forgot/reset, restore screens.
- [x] Logout revokes server-side refresh family, clears store/cache.
- [x] Router guards based on server user, never decoded JWT; backend remains
      authority.
- [x] Skeleton loading, form validation, pending button states.
- [x] Ensure `seller.localhost:5173` dev origin and production rewrite preserve
      headers/cookies/client IP.

## Phase 5 — `packages/auth-client` + admin dashboard

Status: **complete**

- [x] Extract shared dashboard auth into `packages/auth-client` only when
      seller/admin duplication is real (or document explicit justification).
- [x] `packages/auth-client`: axios client, refresh logic, Zustand session store,
      route guard; no business UI.
- [x] Admin app allowed roles `ADMIN` and `SUPER_ADMIN` (remember super admin
      role array is `[SUPER_ADMIN]`).
- [x] Admin login/OTP/reset/restore screens; no self-registration.
- [x] Accept invite flow: validate token, set name/password, create account,
      redirect to admin login (no auto session). Handle expired/used invites.
- [x] Invite creation UI gated on SUPER_ADMIN (if part of scope).
- [x] Admin logout/role-rejection/query-cache behavior matches seller.
- [x] Ensure admin origin/session cannot collide with seller.

## Phase 6 — Production verification and hardening

Status: **complete** (automated checks, production builds, and static artifact
inspection; live staging browser smoke checks are listed in `context.md`)

- [x] Run full checks against production builds, not only dev servers.
- [x] Manual + automated test matrix (automated/unit/static coverage; see
      `context.md` for exact commands and live-staging items):
  - [x] Wrong password shows actual message; enumeration-safe forgot password.
  - [x] No refresh token readable by browser JS; no token in localStorage,
        URLs, HTML, RSC payload, Server Action response, or logs.
  - [x] Parallel requests and two tabs do not sign out on 409.
  - [x] Expired/broken/revoked cookies lead to login without crash.
  - [x] Each app rejects wrong roles; admin/seller sessions isolated.
  - [x] Seller login on localhost subdomains does not overwrite admin session.
  - [x] Logout revokes refresh family server-side; Back/forward shows no
        private data; bfcache/router cache handled.
  - [x] Password reset revokes all sessions and frontend clears local state.
  - [x] Rate limits use real client IP, not shared server IP; spoofed headers
        ignored.
  - [x] Origin/CSRF negative tests on cookie-authenticated mutations.
  - [x] Open-redirect negative tests on `?next=`.
  - [x] `EMAIL_NOT_VERIFIED` handling reaches OTP screen.
  - [x] Become seller grants role and seller login works; no token in URL.
  - [x] Admin invite expiry / one-time use / no auto-session verified.
- [x] Verify production rewrites preserve `Origin`, `Cookie`, `X-Client-Type`,
      `X-Request-ID`, trusted client IP signing, and `Set-Cookie`.
- [x] Check headers: no-store on private/auth responses, secure cookie
      attributes, Helmet/cache behavior.
- [x] Update `context.md` with final handoff, test commands, and any deferred
      backlog items.

## Post-Phase 6 — dashboard loading fix (2026-12-25)

- [x] Diagnosed seller/admin `/api/*` failures through the Vite dev proxies.
- [x] Gateway service targets now fail fast via `requireEnv` when missing;
      configured local gateway `.env` targets and documented them as required.
- [x] Aligned identity/catalog/order client-origin defaults and `.env.example`
      with `http://seller.localhost:5173` and `http://admin.localhost:5174`;
      fixed local identity `.env`.
- [x] Reset the stale dev identity database schema after explicit approval
      (backup at `/tmp/opencode/nexus-identity-db-backup-2026-12-25T01-06-23-678Z.json`);
      reapplied `20261106104452_init` and `prisma/constraints.sql`.
- [x] Verified seller/admin login, refresh, and `/users/me` through both dev
      proxies; headless Chrome renders both login screens without errors.
- [x] Re-ran gateway/identity/order tests and all four affected service builds;
      catalog tests blocked by missing host `libcrypto.so.3` for
      mongodb-memory-server (environment-only).

## Per-surface session audit (2026-12-25)

- [x] Per-surface cookie names (`customer_*`, `seller_*`, `admin_*`) chosen by
      the server from the route; identical name/path/options
      (`httpOnly`, `SameSite=Lax`, `Path=/`, production `Secure`, no `Domain`)
      for set, refresh, and logout/clear.
- [x] Refresh tokens bound to surface in JWT `aud`/`surface` claims and Redis
      family record; seller token rejected on admin refresh/logout and vice
      versa; access middleware requires cookie name/token surface match.
- [x] Surface-specific refresh/logout routes under `/customers`, `/sellers`,
      `/admins`; shared `/auth` retains non-session flows; logout touches only
      the current surface's cookies so concurrent dashboard sessions survive.
- [x] Customer-web uses `customer_access`/`customer_refresh` set and cleared by
      Next.js with matching options; identity never sets customer cookies
      (login/register/refresh return body tokens; logout leaves clearing to
      Next.js).
- [x] Gateway sends `Cache-Control: no-store` on identity/auth/authenticated
      responses (including `Set-Cookie`, `Authorization`/auth-cookie requests,
      and rate-limit `429` responses); focused gateway regression test added.
- [x] Rate limiting uses canonical signed client IP; invalid/absent signatures
      fall back to the TCP peer address (no `req.ip` fallback trusting
      spoofable forwarding headers). Vercel platform IP headers trusted only
      when `VERCEL=1` (or explicit test override) in customer-web and dashboard
      proxies; Vite dev proxies strip forwarding headers and sign socket IP.
- [x] Added `apps/seller-web/vercel.json` and `apps/admin-web/vercel.json`
      with `/api/:path*` rewrite before SPA fallback and
      `x-vercel-enable-rewrite-caching: 0` for `/api/:path*`.
- [x] Concurrent seller/admin session verification through live dev proxies:
      register/login seller at `:5173` and admin at `:5174`, `/users/me` both
      200, refresh both 200 with only their own surfaced cookies, cross-surface
      refresh 401, seller logout clears only seller cookies and admin `/me` +
      refresh still 200; admin logout clears only admin cookies.
- [x] Updated `context.md`, deployment/plan/storefront docs, ADR 0012
      amendment, root/app/service READMEs, and stale backlog notes.

## Recheck (2026-12-25)

- [x] Refresh tokens now carry `aud` = surface and verify against it, in
      addition to the `surface` claim and Redis record.
- [x] Gateway rate-limit `429` responses carry `Cache-Control: no-store`.
- [x] Cross-surface logout does not revoke the other surface's family; normal
      logout isolation still passes.
