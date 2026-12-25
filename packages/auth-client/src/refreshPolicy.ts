import { API_PATHS } from "@nexus/contracts";

/** Endpoints whose 401 must be returned to the caller, never retried through refresh. */
const NON_REFRESHABLE_PATHS = [
  API_PATHS.customers.refresh,
  API_PATHS.customers.logout,
  API_PATHS.sellers.refresh,
  API_PATHS.sellers.logout,
  API_PATHS.admins.refresh,
  API_PATHS.admins.logout,
  API_PATHS.auth.forgotPassword,
  API_PATHS.auth.resetPassword,
  API_PATHS.auth.requestRestore,
  API_PATHS.auth.verifyRestore,
  API_PATHS.customers.login,
  API_PATHS.customers.register,
  API_PATHS.sellers.login,
  API_PATHS.sellers.register,
  API_PATHS.admins.login,
  // Token-addressed invite endpoints are public. Creating an invite
  // (`POST /admins/invites`) is authenticated, so only the token sub-paths skip
  // refresh.
  `${API_PATHS.admins.invites}/`,
] as const;

export function shouldSkipRefresh(url: string | undefined): boolean {
  if (!url) return false;
  const path = url.split("?")[0] ?? url;
  return NON_REFRESHABLE_PATHS.some(
    (candidate) => path === candidate || path.startsWith(candidate),
  );
}
