# 0012 — Three-Surface Frontends, Same-Origin API Rewrites, and Per-Surface Auth

- Status: Accepted
- Date: 2026-12-20
- Deciders: Nexus engineering

## Context

The original shape was two frontends: a Next.js customer storefront and one
React dashboard for sellers + admins with role-based routes. That worked while
the dashboard had no admin surface, but it mixes two very different privilege
levels on one origin and in one bundle.

The identity service already models three client surfaces —
`customer-web`, `seller-web`, `admin-web` — each with its own register/login
routes, active role, rate-limit policy, and audit behaviour (ADR 0002). A
single dashboard would collapse two of those surfaces back into one origin and
one login page.

Two additional constraints matter:

1. **Roles are disjoint.** The account model allows only `[CUSTOMER]`,
   `[CUSTOMER, SELLER]`, `[ADMIN]`, `[SUPER_ADMIN]`. No account needs both
   seller and admin UI, so a shared dashboard saves code but gives no user a
   combined experience.
2. **Cookies follow the host that sets them.** The identity service sets
   session cookies. If both dashboards call the gateway cross-origin, both
   sessions land on the gateway host and overwrite each other. Per-app cookie
   isolation requires each app to be the origin the browser sees.

## Decision

### 1. Three apps and three surfaces

| App                | Surface        | Purpose                                                          |
| ------------------ | -------------- | ---------------------------------------------------------------- |
| `apps/customer-web` | `customer-web` | Storefront (Next.js, SSR-first); customers and sellers shopping   |
| `apps/seller-web`  | `seller-web`   | Client-heavy seller dashboard                                     |
| `apps/admin-web`   | `admin-web`    | Minimal admin dashboard; never shares an origin with seller       |

Admin is a separate deployment and origin. Admin routes and admin-only code
never ship in the seller bundle. This is defense-in-depth on top of the real
boundary — server-side `requireRole` on every protected endpoint.

Build order: storefront end-to-end first, then seller, then minimal admin
(users, shop approval, review moderation, dead letters).

### 2. Auth routes stay split by surface

No customer/seller login or registration merge. Each surface keeps its own
route module, required role, active role, rate-limit policy, and admin denial
audit. `X-Client-Type` is a surface-consistency check and tamper signal, never
an authorization input; authorization comes from the account's roles and the
route guard.

### 3. Same-origin `/api/*` rewrites

Each frontend proxies `/api/*` to the API gateway on its own origin:

```
https://shop.example.com/api/*    → gateway
https://seller.example.com/api/*  → gateway
https://admin.example.com/api/*   → gateway
```

The browser only talks to the app's own origin, so `Set-Cookie` headers from
identity-service land on that app's origin. Each app gets its own cookie jar;
seller and admin sessions cannot overwrite each other.

Proxy requirements:

- Forward the browser's `Origin`, `Cookie`, `X-Client-Type`, and `X-Request-ID`
  headers to the gateway. `requireTrustedOrigin` still validates `Origin` for
  cookie-authenticated state-changing requests, and the app origins stay in the
  allowed-origins list.
- Forward the gateway's `Set-Cookie` headers unchanged to the browser.
- Keep CORS locked to the known app origins on the gateway; the rewrite is a
  server-to-server hop, so browsers never receive cross-origin API responses.

Once every browser flow uses a same-origin rewrite, the identity cookies can
move from `SameSite=None` to `SameSite=Lax` as a follow-up hardening; that
change belongs to the frontend wiring milestone, not this ADR's backend work.

### 4. Shared frontend packages, introduced as duplication appears

Start with `packages/ui` and `packages/api-client` only. Add `auth-client` or
`dashboard` packages later only when seller and admin actually duplicate that
logic. `packages/ui` remains the only home for shadcn/ui.

### 5. Shared backend service kit

The backend P0 work introduces one shared service-kit package for Express
helpers (`catchAsync`, `sendResponse`, `validateRequest`, `notFound`,
`requestId`) and service security primitives (`crypto`, HMAC internal-call
verification, token types, token verification, `authenticate`/`requireRole`
factory). Identity-service and catalog-service already duplicate these and
have drifted; order-service will consume the same package. Each service keeps
its own config, signing, ORM-specific error handling, and DB-backed middleware.

## Consequences

- **Admin isolation is structural.** Separate origin, deployment, bundle, and
  session jar. No seller-facing change can expose admin UI code.
- **Sessions are per app.** Seller and admin can coexist in one browser without
  cookie collisions. The storefront continues to receive customer tokens in
  its server-side session; the rewrite keeps that flow same-origin as well.
- **More deployables.** Three frontends instead of two. The two dashboards are
  thin SPAs over shared packages, so the code cost is small.
- **Proxy is part of the security path.** Each app's rewrite must forward
  `Origin` and cookies accurately; a misconfigured proxy breaks
  `requireTrustedOrigin` or cookie delivery. Documented per app in its README.
- **No auth route merge.** Three surfaces keep three explicit policies. The
  shared mechanics stay in `modules/auth`, the policy stays on the route.
- **Package policy.** `packages/ui` + `packages/api-client` for the frontend;
  `@nexus/service-kit` for backend primitives. Nothing else is shared until
  duplication is proven.

## Amendment (2026-12-25): per-surface session isolation

The original decision relied on hostname isolation alone with shared
`accessToken`/`refreshToken` cookie names. That was hardened before
implementation to defense-in-depth:

- Cookie names are per surface: `customer_access`/`customer_refresh` (set and
  cleared only by the Next.js server), `seller_access`/`seller_refresh`, and
  `admin_access`/`admin_refresh`.
- Identity-service derives the surface from the matched route
  (`/customers/*`, `/sellers/*`, `/admins/*`), never from a client header.
- Session routes are surface-scoped: `/<surface>/refresh-token` and
  `/<surface>/logout`. Refresh tokens are bound to their surface in the JWT
  `aud` and `surface` claims and the Redis refresh-family record, and a token
  minted for one surface is rejected on another.
- Logout revokes and clears only the current route surface's cookies, so
  concurrent seller/admin sessions survive.
- Dashboard Vercel configs rewrite `/api/:path*` before the SPA fallback and
  disable rewrite caching for `/api/:path*`.
