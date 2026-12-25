# Frontend auth deployment prerequisites

Binding operational notes for the Nexus frontend auth work (see
`TODO.md` and `context.md`). Read with
`services/api-gateway/README.md`.

## Network boundary

- `api-gateway` is the only publicly reachable backend service.
- `identity-service` and every other downstream service stay private or accept
  traffic only from the gateway. Identity trusts the gateway's canonical
  `X-Forwarded-For` for rate limiting.
- Each frontend is served from its own origin:

| App | Origin (dev) | Surface |
| --- | --- | --- |
| customer-web | `http://localhost:3000` | `customer-web` |
| seller-web | `http://seller.localhost:5173` | `seller-web` |
| admin-web | `http://admin.localhost:5174` | `admin-web` |

Production uses three distinct origins on the deploy domain(s). Never serve
seller and admin from the same origin or bundle.

## Cookies and tokens

Identity-service derives the client surface from the matched route, never from
a client-supplied header. Each surface has its own cookie names:

| Surface | Access cookie | Refresh cookie | Issuer |
| --- | --- | --- | --- |
| `customer-web` | `customer_access` | `customer_refresh` | Next.js server only |
| `seller-web` | `seller_access` | `seller_refresh` | identity-service via same-origin `/api/*` proxy |
| `admin-web` | `admin_access` | `admin_refresh` | identity-service via same-origin `/api/*` proxy |

- All six cookies are `httpOnly`, `SameSite=Lax`, `Path=/`, host-only (no
  `Domain`), and `Secure` in production. Set, refresh, and logout/clear use
  the identical attributes.
- Customer-web keeps tokens server-side only. Identity returns tokens in the
  JSON body for `/customers/*` and never sets customer cookies itself; the
  Next.js server writes and clears `customer_access`/`customer_refresh`.
- Seller/admin receive tokens only as `httpOnly` cookies; responses contain no
  tokens in the body. Logout clears only the current route surface's cookies,
  so a concurrent session on the other dashboard survives.
- Refresh tokens are bound to their surface in the JWT `aud` claim and
  `surface` claim, and in the Redis refresh-family record. A token minted for
  one surface is rejected on another surface's `/refresh-token` or `/logout`
  route.
- Session endpoints are `/customers/refresh-token`, `/customers/logout`,
  `/sellers/refresh-token`, `/sellers/logout`,
  `/admins/refresh-token`, and `/admins/logout`. Shared `/auth/*` contains only
  non-session flows (forgot/reset password, restore).
- `X-Client-Type` is just a consistency check; it can never change cookie
  names, token delivery, or the refresh surface.

## Client IP forwarding

Identity rate limits key on client IP and per-email. Server-side rewrites/BFFs
must not collapse all users onto the server egress IP, and clients must not be
able to spoof `X-Forwarded-For`.

Trusted frontend servers/BFFs sign the real browser IP with the shared
`CLIENT_IP_HMAC_SECRET`:

```text
X-Nexus-Client-IP: 203.0.113.9
X-Nexus-Client-IP-Timestamp: 1800000000000
X-Nexus-Client-IP-Signature: hex(HMAC-SHA256(secret, "nexus-client-ip:v1:<ip>:<timestamp>"))
```

- Timestamp skew must be within `CLIENT_IP_HMAC_MAX_SKEW_MS` (default 5 min).
- Gateway verifies, strips the signing headers, and sets one canonical
  `X-Forwarded-For` on the upstream request.
- Invalid/expired signatures are logged and ignored; gateway falls back to
  the TCP peer address and never trusts arbitrary `X-Forwarded-For`,
  `X-Real-IP`, or `X-Vercel-Forwarded-For` headers.
- Vercel-hosted frontends trust `x-vercel-forwarded-for` / `x-real-ip` /
  `x-forwarded-for` only when `VERCEL=1` is present in the runtime; direct
  requests to a non-Vercel server fall back to the socket address.
- **customer-web:** derive the browser IP from the trusted platform header on
  Next.js server actions/route handlers/proxy and sign it. Never forward the
  browser's raw `Cookie` headers to the gateway from server-side code.
- **seller-web / admin-web:** production `/api/*` is a same-origin proxy
  (`api/[...path].ts`, Vercel Node function) that signs the real browser IP
  server-side. `apps/seller-web/vercel.json` and `apps/admin-web/vercel.json`
  rewrite `/api/:path*` before the SPA fallback and apply
  `x-vercel-enable-rewrite-caching: 0` to `/api/:path*` so auth responses are
  never cached. The proxy function:
  1. accepts `/api/*` on the app origin,
  2. computes the real client IP from trusted platform headers and signs it,
  3. forwards `Origin`, `Cookie`, `X-Client-Type`, `X-Request-ID`, request
     bodies, and status/response headers including all `Set-Cookie` headers,
  4. never puts tokens in JavaScript-accessible responses.

## Required production environment checks

Gateway:

- `ALLOWED_ORIGINS` includes exact production origins for all three apps.
- `TRUST_PROXY` matches the real edge hop count or trusted proxy list.
- `CLIENT_IP_HMAC_SECRET` equals the value used by the frontend proxies.
- Downstream service URLs point to private/internal addresses.
- Gateway injects `Cache-Control: no-store` on identity-service responses,
  responses carrying `Set-Cookie`, and authenticated requests (auth cookies or
  `Authorization`). Verify Vercel rewrite caching is disabled for `/api/*` as
  above.

Identity-service:

- `CUSTOMER_CLIENT_URL`, `SELLER_CLIENT_URL`, `ADMIN_CLIENT_URL` and optional
  `ALLOWED_ORIGINS` match the exact production origins.
- `NODE_ENV=production` (secure `Lax` cookies).
- Public reachability blocked at the network layer.

Frontend proxies:

- `Set-Cookie` passes through unchanged; no cookie domain rewriting.
- `Origin` and `Cookie` are preserved for cookie-authenticated mutations so
  identity's `requireTrustedOrigin` works (plus `Sec-Fetch-Site` defense).
- `X-Client-Type` is set exactly to the app's surface value, never from an
  untrusted browser override.

## Become-seller handoff

- `POST /customers/me/become-seller` attaches `SELLER` immediately and returns
  the updated user; it does not issue tokens.
- Customer-web may call `/customers/refresh-token` after success, but that
  refresh is best-effort/non-fatal (a 409 race must not fail become-seller).
  Always rely on `GET /users/me` for authoritative roles after the operation.
- Redirect to `<seller origin>/login?from=become-seller`; never put tokens in
  the URL.
