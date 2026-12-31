import { useStore } from "zustand";
import type { UserRole } from "@nexus/contracts";
import type { AuthClient } from "./authClient";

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
