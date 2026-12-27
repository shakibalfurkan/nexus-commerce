# apps/seller-web — seller-web

Vite + React + TanStack Router SPA. Dev port `5173`, origin `http://seller.localhost:5173`.

- Uses a distinct dev hostname and per-surface cookies
  (`seller_access`/`seller_refresh`) set by identity-service, so seller and
  admin sessions do not collide on `localhost` (cookies ignore ports).
- Dev: `/api/*` is proxied to `VITE_GATEWAY_URL` in `vite.config.ts`. The proxy
  strips browser-supplied forwarding headers, sets `X-Client-Type: seller-web`,
  forwards `Origin`, `Cookie`, `Sec-Fetch-Site`, `X-Request-ID`, and signs the
  socket IP with server-only `CLIENT_IP_HMAC_SECRET`.
- Production: `api/[...path].ts` is the same-origin `/api/*` Node/serverless
  proxy (Vercel `api/` function). `vercel.json` rewrites `/api/:path*` before
  the SPA fallback and sends `x-vercel-enable-rewrite-caching: 0` for
  `/api/:path*`. Configure server env `GATEWAY_URL` and
  `CLIENT_IP_HMAC_SECRET`; it trusts platform IP headers only on Vercel
  (`VERCEL=1`, otherwise the socket IP), signs the browser IP, forwards auth
  headers/body, and relays every `Set-Cookie`.
- Env is validated with Zod in `env.ts`; see `.env.example`.
- Shared components come from `@nexus/ui` (`packages/ui`), styled by the single
  shared `globals.css`; auth logic comes from `@nexus/auth-client`.
