import type { UserRoles } from "../../generated/prisma/enums.js";
import type { TClientSurface } from "../../config/clientSurfaces.js";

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

/** Validated body shared by customer and seller registration forms. */
export interface IRegisterSelfServiceRequestDTO {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
  marketingOptIn: boolean;
}

export interface IRegisterSelfServiceInput {
  role: UserRoles[];
  activeRole: UserRoles;
  surface: TClientSurface;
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
