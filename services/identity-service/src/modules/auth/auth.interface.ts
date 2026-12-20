import type { UserRoles } from "../../generated/prisma/enums.js";

/**
 * One per frontend app — the `X-Client-Type` header value. Every register/login
 * route declares the surface it serves so a token minted for one app cannot be
 * produced by another app's endpoint.
 */
export type TClientSurface = "customer-web" | "seller-web" | "admin-web";

export interface IAuthResult {
  id: string;
  email: string;
  role: UserRoles[];
  accessToken?: string;
  refreshToken?: string;
}

export interface ITokenRefreshResult {
  accessToken: string;
  refreshToken: string;
  role: UserRoles[];
}

/** Input shared by every login surface after its own role gate. */
export interface ICredentialLoginInput {
  email: string;
  password: string;
}

export interface IRegisterSelfServiceInput {
  role: UserRoles[];
  activeRole: UserRoles;
  email: string;
  password: string;
  name: string;
  acceptTerms: boolean;
  marketingOptIn?: boolean;
}

export interface IRequestContext {
  clientType: string | undefined;
  ipAddress: string | undefined;
  userAgent: string | undefined;
}
