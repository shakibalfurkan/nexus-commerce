# apps/customer-web — Customer storefront (`customer-web`)

Next.js App Router, SSR-first. Dev port `3000` (`http://localhost:3000`).

- `/api/*` is rewritten to `GATEWAY_URL` in `next.config.ts` so browser calls stay same-origin.
- Env is validated with Zod in `env.ts`; see `.env.example`.
- Shared components come from `@nexus/ui` (`packages/ui`), styled by the single shared `globals.css`.
