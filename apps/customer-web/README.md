# apps/customer-web — Customer storefront (`customer-web`)

Next.js App Router, SSR-first. Dev port `3000` (`http://localhost:3000`).

- Auth mutations are Server Actions in `src/features/auth/actions.ts`: they call
  the gateway server-side (never forwarding browser cookies), validate with
  `@nexus/contracts`, receive tokens only in the JSON body for
  `X-Client-Type: customer-web`, and persist them in server-owned `httpOnly`
  `customer_access`/`customer_refresh` cookies (`SameSite=Lax`, `Secure` in
  production, no `Domain`, `maxAge` from JWT expiry). Identity-service never
  sets these cookies; the Next.js server sets and clears them with identical
  attributes. Actions return `Result<T>` and never expose tokens to browser
  code.
- Server Components read the signed-in user through `getCurrentUser()` (React
  `cache()` + authoritative `GET /users/me`); tokens are never decoded in the
  browser. The only browser-facing BFF read is `GET /api/auth/me` (same-origin,
  `no-store`, user DTO only). There is no catch-all `/api/*` rewrite.
- `src/proxy.ts` refreshes the session only when the access token is near expiry
  and a refresh cookie exists via `/customers/refresh-token` (tokens returned
  in the JSON body, surface-bound via JWT `aud`/`surface` and Redis), promotes
  rotated cookies on both request and response, clears cookies only on a
  refresh `401`, and keeps the session on `409`/transient/rate-limit
  failures. Logout calls `/customers/logout`.
- Server-side gateway calls sign the real browser IP with server-only
  `CLIENT_IP_HMAC_SECRET` for identity-service rate limiting; platform IP
  headers are trusted only when the runtime has `VERCEL=1`, otherwise the TCP
  peer address is used.
- `?next=` redirects are validated by `safeNextPath` (relative same-origin
  paths only). Logout revokes the refresh family, clears cookies, clears the
  query cache, and lands on a no-store login route.
- Env is validated with Zod in `src/env.ts`; see `.env.example`.
- Shared components come from `@nexus/ui` (`packages/ui`), styled by the single
  shared `globals.css`. Components live in `src/features/auth/components/`.

- App Router files live in `src/app/`, grouped into `(shop)`, `(auth)`, and `(account)` without changing URLs. Domain code lives in `src/features/` and server helpers in `src/lib/server/`.
