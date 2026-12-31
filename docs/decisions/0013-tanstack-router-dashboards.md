# 0013 — TanStack Router for seller and admin dashboards

- Status: Accepted
- Date: 2026-12-28
- Deciders: Nexus engineering

## Context

`apps/seller-web` and `apps/admin-web` were React Router SPAs. The frontend
guide standardizes dashboard structure and URLs around typed file-based routing,
route-level guards and validated search params (`from`, `logout`, `reset`,
`restored`, `resetToken`, `email`, `welcome`, and the admin invite `token`).
Auth state lives in `@nexus/auth-client`, which must stay router-agnostic.

## Decision

Use TanStack Router (`@tanstack/react-router` and `@tanstack/router-plugin`) for
`apps/seller-web` and `apps/admin-web`, with React and Vite. Routes live in
`src/routes/` with mixed flat and directory files; the generated
`src/routeTree.gen.ts` is committed and excluded from lint and formatting. Auth
guards call the awaitable `@nexus/auth-client` session check in `beforeLoad` and
keep side effects in route components. Search params are validated with Zod in
`features/auth/schemas.ts`. `apps/customer-web` keeps the Next.js App Router.

## Consequences

- Routes, links, redirects and search params are type-checked, and unknown URLs
  render `NotFound` through the router's default not-found component.
- Both dashboards follow the same routing structure and can share router-free
  components from `packages/web-shared`.
- `@nexus/auth-client` no longer depends on React Router.
- Route changes must regenerate `src/routeTree.gen.ts` via the Vite plugin.
