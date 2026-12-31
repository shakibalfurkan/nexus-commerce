import { useEffect, useRef, useState } from "react";
import { redirect } from "@tanstack/react-router";
import {
  hasAllowedRole,
  useAuthSession,
  type AuthApiError,
  type SessionState,
} from "@nexus/auth-client";
import type { UserResponse, UserRole } from "@nexus/contracts";
import { authClient } from "./authClient";

export type RoleGuardDecision =
  | { kind: "loading" }
  | { kind: "allow"; user: UserResponse }
  | { kind: "denied"; user: UserResponse }
  | { kind: "session-error"; error: AuthApiError }
  | { kind: "redirect-login" };

export function decideRoleGuard(
  state: Pick<SessionState, "status" | "user" | "error">,
  allowedRoles: readonly UserRole[],
): RoleGuardDecision {
  if (state.status === "loading") {
    return { kind: "loading" };
  }

  if (state.status === "error" && state.error) {
    return { kind: "session-error", error: state.error };
  }

  if (state.status === "authenticated" && state.user) {
    return hasAllowedRole(state.user.role, allowedRoles)
      ? { kind: "allow", user: state.user }
      : { kind: "denied", user: state.user };
  }

  return { kind: "redirect-login" };
}

/**
 * Shared `beforeLoad` for role-guarded routes: wait for the session check,
 * then send signed-out visitors to login (keeping the attempted URL).
 * Denied/session-error outcomes are rendered by the route component, so
 * `beforeLoad` stays side-effect free apart from the session read.
 */
export function createRoleGuardBeforeLoad(allowedRoles: readonly UserRole[]) {
  return async ({
    location,
  }: {
    location: { pathname: string; searchStr: string };
  }) => {
    await authClient.ensureSession();
    const decision = decideRoleGuard(
      authClient.store.getState(),
      allowedRoles,
    );
    if (decision.kind === "redirect-login") {
      throw redirect({
        to: "/login",
        state: { from: `${location.pathname}${location.searchStr}` },
        replace: true,
      });
    }
  };
}

export type GuestGuardDecision = "allow" | "redirect-home";

export function decideGuestGuard(
  state: Pick<SessionState, "status" | "user">,
): GuestGuardDecision {
  return state.status === "authenticated" && state.user
    ? "redirect-home"
    : "allow";
}

export function useRoleGuard(allowedRoles: readonly UserRole[]) {
  const status = useAuthSession(authClient, (state) => state.status);
  const user = useAuthSession(authClient, (state) => state.user);
  const error = useAuthSession(authClient, (state) => state.error);
  const decision = decideRoleGuard({ status, user, error }, allowedRoles);
  const deniedCandidate = decision.kind === "denied" ? decision.user : null;
  const [deniedUser, setDeniedUser] = useState<UserResponse | null>(
    () => deniedCandidate,
  );

  if (deniedCandidate && deniedUser?.id !== deniedCandidate.id) {
    setDeniedUser(deniedCandidate);
  }

  const logoutUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!deniedCandidate) {
      logoutUserId.current = null;
      return;
    }
    if (logoutUserId.current === deniedCandidate.id) return;

    logoutUserId.current = deniedCandidate.id;
    // End the wrong-surface session server-side, then clear local state.
    void authClient.logout().catch(() => {
      authClient.endLocalSession();
    });
  }, [deniedCandidate]);

  return {
    decision,
    deniedUser: deniedCandidate ?? deniedUser,
  };
}
