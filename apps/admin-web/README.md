# apps/admin-web — admin-web

Vite + React + TanStack Router SPA. Dev port `5174`, origin `http://admin.localhost:5174`.

- Routing: TanStack Router file-based routes live in `src/routes/`, with
  `src/routeTree.gen.ts` generated and committed. Auth routes use the `_auth`
  layout (`accept-invite` is public), the admin guard is in
  `src/routes/_dashboard/route.tsx`, login redirects preserve
  `location.state.from`, and unknown URLs render `NotFound`.

- Separate origin and bundle from seller-web; admin sessions use
  `admin_access`/`admin_refresh` cookies and never collide with seller's
  `seller_access`/`seller_refresh` cookies (host-only across
  `seller.localhost` and `admin.localhost`).
- Dev: `/api/*` is proxied to `VITE_GATEWAY_URL` in `vite.config.ts`. The proxy
  strips browser-supplied forwarding headers, sets `X-Client-Type: admin-web`,
  forwards `Origin`, `Cookie`, `Sec-Fetch-Site`, `X-Request-ID`, and signs the
  socket IP with server-only `CLIENT_IP_HMAC_SECRET`.
- Production: `api/[...path].ts` is the same-origin `/api/*` Node/serverless
  proxy (Vercel `api/` function). `vercel.json` rewrites `/api/:path*` before
  the SPA fallback and sends `x-vercel-enable-rewrite-caching: 0` for
  `/api/:path*`. Configure server env `GATEWAY_URL` and
  `CLIENT_IP_HMAC_SECRET`; platform IP headers are trusted only on Vercel.
- Admin accounts are invite-only (`/accept-invite?token=...`); no
  self-registration route exists. Invite creation is gated to `SUPER_ADMIN` in
  the UI and enforced by the backend.
- Env is validated with Zod in `env.ts`; see `.env.example`.
- Shared components come from `@nexus/ui` (`packages/ui`), styled by the single
  shared `globals.css`; auth logic comes from `@nexus/auth-client`.
