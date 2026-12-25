import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useStore } from "zustand";
import type { UserResponse, UserRole } from "@nexus/contracts";
import type { AuthClient } from "./authClient";
import type { AuthApiError } from "./errors";

export function hasAllowedRole(
  userRoles: readonly UserRole[],
  allowedRoles: readonly UserRole[],
): boolean {
  return allowedRoles.some((role) => userRoles.includes(role));
}

export function useAuthSession<T>(
  auth: AuthClient,
  selector: (state: ReturnType<AuthClient["store"]["getState"]>) => T,
): T {
  return useStore(auth.store, selector);
}

export interface RequireRoleProps {
  auth: AuthClient;
  allowedRoles: readonly UserRole[];
  children: ReactNode;
  loadingFallback: ReactNode;
  deniedFallback?: (user: UserResponse) => ReactNode;
  errorFallback?: (error: AuthApiError, retry: () => void) => ReactNode;
}

export function RequireRole({
  auth,
  allowedRoles,
  children,
  loadingFallback,
  deniedFallback,
  errorFallback,
}: RequireRoleProps) {
  const location = useLocation();
  const status = useAuthSession(auth, (state) => state.status);
  const user = useAuthSession(auth, (state) => state.user);
  const error = useAuthSession(auth, (state) => state.error);
  const [deniedUser, setDeniedUser] = useState<UserResponse | null>(null);

  const isAllowed = user
    ? hasAllowedRole(user.role, allowedRoles)
    : false;

  useEffect(() => {
    if (
      status !== "authenticated" ||
      !user ||
      isAllowed ||
      deniedUser !== null
    ) {
      return;
    }

    setDeniedUser(user);
    // End the wrong-surface session server-side, then clear local state.
    void auth.logout().catch(() => {
      auth.endLocalSession();
    });
  }, [auth, deniedUser, isAllowed, status, user]);

  if (status === "loading") {
    return <>{loadingFallback}</>;
  }

  if (deniedUser) {
    return (
      <>
        {deniedFallback ? (
          deniedFallback(deniedUser)
        ) : (
          <main className="flex min-h-screen items-center justify-center p-6">
            <section className="max-w-md space-y-2 text-center">
              <h1 className="text-xl font-semibold">Access denied</h1>
              <p className="text-muted-foreground">
                This account does not have access to this dashboard.
              </p>
            </section>
          </main>
        )}
      </>
    );
  }

  if (status === "error" && error) {
    return (
      <>
        {errorFallback ? (
          errorFallback(error, () => {
            void auth.hydrate();
          })
        ) : (
          <main className="flex min-h-screen items-center justify-center p-6">
            <section className="max-w-md space-y-3 text-center">
              <h1 className="text-xl font-semibold">
                We could not verify your session
              </h1>
              <p className="text-muted-foreground">{error.message}</p>
              <button
                type="button"
                className="rounded-md border px-3 py-2 text-sm"
                onClick={() => void auth.hydrate()}
              >
                Try again
              </button>
            </section>
          </main>
        )}
      </>
    );
  }

  if (status === "unauthenticated" || !user) {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (!isAllowed) {
    return <>{loadingFallback}</>;
  }

  return <>{children}</>;
}
