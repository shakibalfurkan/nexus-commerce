/**
 * Canonical paths after the browser-facing `/api` prefix has been stripped.
 * The gateway mounts identity-service at `/identity-service`, and the service
 * itself mounts every route under `/api/v1`.
 */
export const IDENTITY_PREFIX = "/identity-service/api/v1";

export const API_PATHS = {
  customers: {
    register: `${IDENTITY_PREFIX}/customers/register`,
    login: `${IDENTITY_PREFIX}/customers/login`,
    refresh: `${IDENTITY_PREFIX}/customers/refresh-token`,
    logout: `${IDENTITY_PREFIX}/customers/logout`,
    becomeSeller: `${IDENTITY_PREFIX}/customers/me/become-seller`,
  },
  sellers: {
    register: `${IDENTITY_PREFIX}/sellers/register`,
    login: `${IDENTITY_PREFIX}/sellers/login`,
    refresh: `${IDENTITY_PREFIX}/sellers/refresh-token`,
    logout: `${IDENTITY_PREFIX}/sellers/logout`,
  },
  admins: {
    login: `${IDENTITY_PREFIX}/admins/login`,
    refresh: `${IDENTITY_PREFIX}/admins/refresh-token`,
    logout: `${IDENTITY_PREFIX}/admins/logout`,
    invites: `${IDENTITY_PREFIX}/admins/invites`,
    invite: (token: string) =>
      `${IDENTITY_PREFIX}/admins/invites/${encodeURIComponent(token)}`,
    acceptInvite: (token: string) =>
      `${IDENTITY_PREFIX}/admins/invites/${encodeURIComponent(token)}/accept`,
  },
  users: {
    me: `${IDENTITY_PREFIX}/users/me`,
    verifyEmail: `${IDENTITY_PREFIX}/users/me/email/verify`,
    resendEmail: `${IDENTITY_PREFIX}/users/me/email/resend`,
  },
  auth: {
    forgotPassword: `${IDENTITY_PREFIX}/auth/forgot-password`,
    resetPassword: `${IDENTITY_PREFIX}/auth/reset-password`,
    requestRestore: `${IDENTITY_PREFIX}/auth/restore/request`,
    verifyRestore: `${IDENTITY_PREFIX}/auth/restore/verify`,
  },
} as const;
