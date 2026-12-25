# Storefront Auth (Next.js BFF) — Design

Status: implemented by `apps/customer-web`; this document defines the
customer-web server-side session contract.

The customer storefront is a server-side BFF. The browser never talks to
`identity-service` directly and never receives a token it can read.

## Trust boundary

```
browser  ──HTTPS──▶  Next.js server (BFF)  ──signed/internal──▶  identity-service
```

- `identity-service` is not public; only `api-gateway` is. The BFF reaches it
  through the gateway or an internal boundary, never by exposing the service to
  the browser.
- The browser holds only opaque `HttpOnly` cookies. No token is ever placed in
  `localStorage`, `sessionStorage`, a readable cookie, or inline HTML.
- All token handling (login, refresh, logout) happens in Route Handlers and
  `proxy.ts` on the server.

## Cookies

The BFF owns two cookies on its own origin:

| Cookie | Contents | Attributes |
| --- | --- | --- |
| `customer_access` | short-lived access JWT | `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production |
| `customer_refresh` | rotating refresh JWT | `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production |

Rules:

- `Secure` in production/previews (HTTPS only); never set `Domain`.
- `SameSite=Lax` is required. Do not use `None`; the dashboard-only
  cross-site setup does not apply to a same-site BFF.
- No `Domain` attribute (host-only cookie) unless a deliberate subdomain
  topology requires it.
- `Path=/` so `proxy.ts` sees the cookies on every route.
- Cookie `maxAge` must not outlive the token the server put in it.

`identity-service` returns tokens in the response body only for the
`/customers/*` surface (and never sets cookies there). The BFF calls
`/customers/login`, `/customers/register`, `/customers/refresh-token`, and
`/customers/logout` with `X-Client-Type: customer-web`, reads tokens from the
JSON body, and writes/clears `customer_access`/`customer_refresh` itself. The
tokens never reach the browser. Customer refresh tokens carry `surface:
"customer-web"` in the JWT and Redis family record, so they cannot be used on
seller/admin routes.

## Refresh only in `proxy.ts`

`proxy.ts` (Next.js middleware/proxy layer) is the **only** place that refreshes
a session.

- Refresh shortly before access-token expiry, not on every request. Inspect the
  access token `exp` (or a cheap server-side check) and refresh when less than
  ~30–60 seconds remain.
- Do not refresh on static asset requests or requests that do not need a
  session.
- Use a single-flight guard per session (an in-process promise keyed by a hash
  of the refresh token, or a short Redis lock) so concurrent requests do not
  race the same refresh token.

On successful refresh:

1. Call `POST /customers/refresh-token` with `X-Client-Type: customer-web`,
   carrying the refresh token (`{ refreshToken }` from the server-held cookie).
2. Receive the new access and refresh tokens in the body.
3. Write the new cookies to **both**:
   - `request.cookies.set(...)` so the current request/render sees the new
     session immediately, and
   - `response.cookies.set(...)` so the browser persists them.
4. Continue the request (`NextResponse.next({ request })`) or apply the same
   cookie writes to any redirect response.

If only the response is updated, the current render still reads the old
(possibly expired) access token. If only the request is updated, the browser
keeps the old token and the next request refreshes again.

## Handling 409 from refresh

`identity-service` keeps the immediately previous refresh-token hash for 10
seconds after rotation. A client that races two refreshes with the same token
receives `409 Conflict` instead of having its whole session revoked.

BFF behaviour on `409`:

- **Keep the existing cookies.** Do not clear them, do not log the user out,
  and do not treat the session as revoked.
- Let the in-flight request continue with the current access token, or retry
  once after the single-flight refresh completes.
- Only a `401` means the family was revoked/expired: clear both cookies and
  redirect to login.

Treating `409` like `401` (clearing cookies) would turn a harmless concurrency
race into a logout.

## Origin checks on mutating Route Handlers

`SameSite=Lax` is not the only CSRF defence. Every mutating Route Handler
(`POST`, `PUT`, `PATCH`, `DELETE`) must:

- read the `Origin` header and compare it to an explicit allowlist of storefront
  origins;
- reject requests with a missing or unknown `Origin` when the request is
  authenticated by cookies;
- reject `Sec-Fetch-Site: cross-site` as a second signal where available.

Return a generic `403` without reflecting the origin. Origin validation is a
server-side check in the BFF; it is not a client-side concern.

## Forwarding the real client IP

`identity-service` applies per-IP and per-email rate limits on login. The BFF
must forward the real client IP so those limits apply to the user, not to the
Next.js server's single egress address.

- The BFF derives the client IP from its own trusted proxy chain and sends one
  canonical value (for example `X-Client-IP`) on calls to identity-service.
- `identity-service` must trust that header **only** from the Next.js BFF.
  Concretely: the BFF and identity-service share an internal boundary or HMAC
  signature (per project rules), and identity-service ignores/strips any
  client-supplied `X-Client-IP`/`X-Forwarded-For` at the edge.
- Never trust an arbitrary `X-Forwarded-For` value from the public internet.
  Today the rate limiter keys on the whole header value; a directly reachable
  identity-service would let an attacker spoof it. The production topology
  must make the service reachable only through the trusted gateway/BFF.

## Non-goals and failure rules

- No refresh in Client Components, Server Actions, or the browser.
- No token in URLs, HTML, logs, or error reports.
- Logout: call `POST /customers/logout` with the server-held refresh token,
  then clear `customer_access`/`customer_refresh` with exactly the attributes
  used to set them.
- If Redis/identity-service is unavailable, fail the request explicitly; do not
  silently downgrade to client-side tokens.
- Access-token and refresh-token lifetimes are enforced server-side; the BFF
  must not extend either.
