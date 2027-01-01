# Nexus frontend guide

These are the rules for all frontend work in `apps/`. There are three separate apps, one per role. This replaces any older note about a shared seller and admin dashboard.

## Stack

| Concern     | customer-web                                                     | seller-web and admin-web                                     |
| ----------- | ---------------------------------------------------------------- | ------------------------------------------------------------ |
| Framework   | Next.js App Router, SSR-first                                    | React and Vite SPA                                           |
| Routing     | App Router                                                       | TanStack Router, file-based, mixed flat and directory routes |
| Server data | Server Components; TanStack Query and axios for live client data | TanStack Query and axios                                     |
| Forms       | react-hook-form v7 and Zod                                       | react-hook-form v7 and Zod                                   |
| UI          | shadcn                                                           | shadcn                                                       |

## Rules for all apps

- Domain code goes in `src/features/<name>/`. Route and page files only compose it.
- Imports go one way: `app` and `routes`, then `features`, then `components` and `lib`. `components` and `lib` never import from `features`.
- A feature may import the public session functions and types of `auth`, such as `currentUser`. Otherwise features don’t import each other.
- Create a folder or file only when it has real content. Entries marked `later` wait for their feature. No barrel `index.ts` files.
- Components are `PascalCase.tsx`. Other files and feature folders are `camelCase`. URL folders and route files follow the URL.
- Query keys include every variable the request uses.
- No data fetching in `useEffect`.
- Filters, sorting and pagination live in the URL.
- The API enforces permissions. Frontend guards only control what the user sees.

### Shared packages

| Package               | Holds                                                                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@nexus/contracts`    | Form and API Zod schemas                                                                                                                                        |
| `@nexus/auth-client`  | Browser auth: axios, refresh, session store, role helpers. No router imports                                                                                    |
| `@nexus/ui`           | shadcn primitives                                                                                                                                               |
| `packages/web-shared` | Components both dashboards use, such as AuthCard, FormControls, AppSidebar, DashboardShell, NavUser and PageHeader. No router imports: pass links as props or `renderLink`. Include it in Tailwind’s source scanning |

## customer-web structure

```text
apps/customer-web/
├── src/
│   ├── app/                          # routing files only
│   │   ├── (shop)/
│   │   │   ├── page.tsx
│   │   │   ├── layout.tsx            # later: navbar and footer
│   │   │   └── products/ shops/ cart/    # later
│   │   ├── (auth)/
│   │   │   ├── layout.tsx
│   │   │   ├── loading.tsx
│   │   │   └── login/ register/ forgot-password/ reset-password/ restore/ verify-email/
│   │   ├── (account)/
│   │   │   ├── account/              # page.tsx, loading.tsx
│   │   │   ├── become-seller/page.tsx
│   │   │   └── checkout/             # later
│   │   ├── api/auth/me/route.ts
│   │   ├── layout.tsx, providers.tsx
│   │   ├── error.tsx, not-found.tsx
│   │   └── globals.css, favicon.ico
│   ├── features/
│   │   ├── auth/
│   │   │   ├── components/           # AuthCard, AuthField, auth forms
│   │   │   ├── server/               # currentUser.ts, serverAuth.ts
│   │   │   ├── actions.ts
│   │   │   └── useAuthErrorHandler.ts
│   │   ├── account/components/              # AccountActions
│   │   ├── sellerOnboarding/components/     # BecomeSellerForm
│   │   └── catalog/ cart/ checkout/ orders/ reviews/    # later
│   ├── lib/
│   │   ├── server/                   # gateway, authCookies, sessionTokens, refreshPolicy,
│   │   │                             # clientIp, clientIpCore, sameOrigin
│   │   ├── actionError.ts
│   │   └── searchParams.ts
│   ├── env.ts
│   └── proxy.ts
├── tests/
└── next.config.ts, package.json, tsconfig.json ...
```

- Server Components read through the gateway. Forms write through Server Actions.
- Use TanStack Query and axios only for client data that changes live, through a same-origin route handler. Tokens stay in cookies.
- Add `import "server-only"` to server files used only by pages and actions. Don’t add it to files that `proxy.ts` or tests import without checking that both still work.

## seller-web structure

```text
apps/seller-web/
├── api/[...path].ts                  # Vercel proxy, unchanged
├── src/
│   ├── main.tsx                      # <Providers><RouterProvider router={router} /></Providers>
│   ├── routeTree.gen.ts              # generated: commit it, never edit it
│   ├── app/
│   │   ├── providers.tsx
│   │   ├── router.tsx
│   │   └── layouts/                  # AuthLayout, DashboardLayout, navConfig
│   ├── routes/                       # URL, guard and search schema only
│   │   ├── __root.tsx
│   │   ├── _auth/                    # route, login, register, forgot-password, reset-password, restore
│   │   ├── verify-email.tsx
│   │   └── _dashboard/
│   │       ├── route.tsx             # seller guard
│   │       ├── index.tsx             # /
│   │       ├── shop.settings.tsx     # later: /shop/settings (flat)
│   │       └── products/             # later (directory): index.tsx, $productId.tsx
│   ├── features/
│   │   ├── auth/
│   │   │   ├── pages/
│   │   │   ├── components/
│   │   │   ├── guards.ts
│   │   │   ├── schemas.ts            # search params only
│   │   │   └── useLogout.ts
│   │   ├── dashboard/pages/DashboardPage.tsx
│   │   └── shop/ products/ orders/ payouts/    # later
│   ├── components/feedback/          # RouteError, NotFound (PageLoader lives in @nexus/web-shared)
│   └── lib/queryClient.ts
└── env.ts, vite.config.ts, vercel.json, index.html ...
```

## admin-web structure

Same as seller-web, except these parts:

```text
src/
├── routes/
│   ├── _auth/              # route, login, accept-invite, forgot-password, reset-password, restore
│   ├── verify-email.tsx
│   └── _dashboard/
│       ├── route.tsx       # admin guard
│       ├── index.tsx
│       └── invites.tsx
└── features/
    ├── auth/
    ├── dashboard/
    ├── invites/
    └── users/ shops/ deadLetters/     # later
```

- The admin guard accepts ADMIN and SUPER\_ADMIN.
- `/invites` shows the inline “Super admin access required” card to other admins, without signing them out.
- `accept-invite` is public.

## TanStack Router setup

Install `@tanstack/react-router` and `@tanstack/router-plugin`. In Vite, the router plugin goes before React ([setup guide](https://tanstack.com/router/latest/docs/installation/with-vite.md)):

```ts
// vite.config.ts, keep the other plugins
import { tanstackRouter } from "@tanstack/router-plugin/vite";

plugins: [
  tanstackRouter({ target: "react", autoCodeSplitting: true }),
  react(),
];
```

```tsx
// src/app/router.tsx
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "@/routeTree.gen";
import { queryClient } from "@/lib/queryClient";
import { NotFound } from "@/components/feedback/NotFound";
import { PageLoader } from "@/components/feedback/PageLoader";
import { RouteError } from "@/components/feedback/RouteError";

export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  defaultPendingComponent: PageLoader,
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: NotFound,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
```

```tsx
// src/routes/__root.tsx
import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    component: Outlet,
  },
);
```

### Session and guards

- `@nexus/auth-client` is the only source of session state, axios and refresh logic. Don’t add a second axios instance or a `meQuery` copy of the session.
- `beforeLoad` waits for the session check and redirects. If the package has no awaitable check, add one there.
- Signed-out users go to login, keeping the attempted page in `location.state.from`. Signed-in users are redirected away from login and register.
- A wrong role signs the user out and shows the denied card. A failed session check shows the retry card, not the login page.
- Those cards and the sign-out live in the route component. `beforeLoad` has no side effects, because preloading runs it.

### Search params

- Validate them with `validateSearch` and a Zod 4 schema in `features/auth/schemas.ts` ([guide](https://tanstack.com/router/latest/docs/guide/search-params)).
- Keep these: `from`, `logout`, `reset`, `restored`, `resetToken`, `email`, `welcome`, plus the invite link’s parameter.
- Values are parsed as JSON, so `welcome=1` arrives as a number. Use `z.coerce.string().min(1).optional()` for values from links.
- Show an invalid-link message when a required token is missing.

## Forms

- Schemas shared with the backend stay in `@nexus/contracts`. A feature’s `schemas.ts` holds only UI-only and search-param schemas.
- Connect them with `zodResolver` and infer the types from them.
- Use `useController` for custom inputs such as image upload and rich text.
- Use `useFieldArray` for repeating rows such as attributes and variants. Use `field.id` as the key.
- Split large forms into section components and share the form with `FormProvider`.
- Read live values with `useWatch` where they are needed, not `watch()` at the top of the form.
- Show server field errors with `setError`.
- Dashboards submit with `useMutation`, then invalidate the affected queries. customer-web calls its Server Action from `handleSubmit`.

## Migration order

Move existing code first and keep behaviour, URLs and query parameter names the same.

- [x] Record baseline typecheck, lint, test and build results for all three apps
- [x] seller-web: move files, switch to TanStack Router, remove React Router
- [x] admin-web: the same, then delete `RequireRole` and React Router from `@nexus/auth-client`
- [x] Add Vitest to both dashboards, covering guard decisions and search schemas
- [x] Move identical dashboard components into `packages/web-shared`, as a separate commit
- [x] customer-web: move `app`, `features`, `lib`, `env.ts` and `proxy.ts` into `src/`, add `error.tsx` and `not-found.tsx`
- [x] customer-web: update the `@/` alias, `components.json` and test paths
- [x] Update AGENTS.md and README routing notes, add a short ADR in `docs/decisions/`, delete `docs/frontend-structure.md`

Commit after each step. Stop if a step fails its checks.

## Done when

- Typecheck, lint, tests and build pass in all three apps.
- Signed out, signed in, wrong role, failed session check, expired session and unknown URL behave correctly. Unknown URLs show NotFound.
- Reset-password and invite links open with their token.
- `routeTree.gen.ts` is committed and excluded from lint and formatting.
- Anything that could not be verified is listed.
