# Handoff context — Nexus frontend auth & frontend-guide migration

## Last updated (2026-12-31)

Follow-up audit and fixes after the TanStack Router + frontend-guide migration
(`0c1ce25`–`f0227b9`), covering admin/seller login stalls, shared-host cookie
isolation, refresh Web Lock timeout, duplicate session query cleanup, and
production build verification.

## Completed

1. **Surface-aware cookie selection on shared hosts**
   - `packages/service-kit/src/authMiddleware.ts`: When `X-Client-Type` names a
     known surface (`customer-web`, `seller-web`, `admin-web`), `authenticate`
     reads only that surface's cookie (`customer_access`, `seller_access`,
     `admin_access`), refuses cross-surface fallback, and still enforces
     `decoded.surface === cookieEntry.surface`.
   - `packages/service-kit/dist/` rebuilt to match `src/`.
   - Tests added in `packages/service-kit/tests/authMiddleware.test.ts`.
2. **Refresh lock timeout guard**
   - `packages/auth-client/src/authClient.ts`: 10s `AbortController` timeout
     around acquiring `navigator.locks.request("nexus:auth-refresh:<surface>")`
     (cleared synchronously once acquired so `performRefresh()` keeps its own
     axios timeout). Fails with `REFRESH_LOCK_TIMEOUT` instead of hanging.
3. **Login and registration redirect races fixed**
   - `apps/admin-web/src/features/auth/pages/AdminLoginPage.tsx`,
     `apps/seller-web/src/features/auth/pages/LoginPage.tsx`, and
     `apps/seller-web/src/features/auth/pages/RegisterPage.tsx`: When
     `status === "authenticated"` is triggered by an active submit
     (`mutation.isPending || mutation.isSuccess`), render `<AuthFormSkeleton />`
     so `onSuccess` executes its single navigation (`nextPath` for login,
     `/verify-email?welcome=1` for seller registration).
   - Login guest-redirect fallback uses `<Navigate href={nextPath} replace />`
     so query strings in `state.from` are preserved.
4. **Removed duplicate `useCurrentUser` (`meQuery`) copy of session state**
   - Removed `apps/{admin,seller}-web/src/features/auth/useCurrentUser.ts`.
   - Dashboards read `useAuthSession(authClient, (state) => state.user)`
     directly from `@nexus/auth-client`, matching `docs/frontend-guide.md`.
   - Cleaned up `providers.tsx`, `DashboardPage.tsx`, `AdminLoginPage.tsx`,
     `LoginPage.tsx`, `RegisterPage.tsx`, and `VerifyEmailPage.tsx`.
5. **Avoided duplicate DB query on `GET /users/me`**
   - `services/identity-service/src/middlewares/auth.ts` attaches the account
     row loaded by `requireActiveAccount()` to `req.activeAccount`;
     `UserController.getUserMe` reuses it instead of querying Postgres twice.
6. **Docs updated**
   - `docs/frontend-guide.md`: checked off completed migration-order items and
     updated `PageLoader` note to reflect `@nexus/web-shared`.

## Remaining / needs user action

- **Origin env config for plain `localhost`:** `services/api-gateway/.env` and
  `services/identity-service/.env` currently allow
  `http://admin.localhost:5174` and `http://seller.localhost:5173`. If you open
  the dashboards via `http://localhost:5174` / `http://localhost:5173`, add
  those origins to `ALLOWED_ORIGINS` in both `.env` files so cookie-authenticated
  `POST` requests (`refresh-token`, `logout`) pass `requireTrustedOrigin`.
- **`server-only` package in `apps/customer-web`:** Not installed in
  `apps/customer-web/package.json`, so `import "server-only"` was not added to
  `src/features/auth/server/{currentUser,serverAuth}.ts`. Install `server-only`
  explicitly if you want build-time import guards enforced by `tsc`.
- **Empty folders intentionally kept:** `apps/customer-web/components` and
  `apps/customer-web/hooks` were left untouched per user request.
- **Manual / browser E2E checks:** Verify signed-out, signed-in, wrong-role,
  failed session, expired session, unknown URL (`NotFound`), reset-password, and
  admin invite flows in a real browser against running services.
