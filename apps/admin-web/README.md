# apps/admin-web — admin-web

Vite + React + React Router SPA. Dev port `5174`, origin `http://admin.localhost:5174`.

- Uses a distinct dev hostname so `accessToken`/`refreshToken` cookies set by
  identity-service do not collide with the other dashboard on `localhost`
  (cookies ignore ports).
- `/api/*` is proxied to `VITE_GATEWAY_URL` in `vite.config.ts`, forwarding
  `Origin`, `Cookie`, `X-Client-Type`, and `X-Request-ID` unchanged.
- Env is validated with Zod in `env.ts`; see `.env.example`.
- Shared components come from `@nexus/ui` (`packages/ui`), styled by the single shared `globals.css`.
