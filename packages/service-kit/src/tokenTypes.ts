import type { JwtPayload } from "jsonwebtoken";

/** Roles identity-service can mint; mirrored as a string union so non-Prisma services share it. */
export type UserRole = "SUPER_ADMIN" | "ADMIN" | "SELLER" | "CUSTOMER";

/** Token kinds identity-service issues. */
export type TTokenType = "access" | "refresh";

/** Claims carried by every JWT identity-service issues. */
export interface ITokenPayload {
  id: string;
  role: UserRole[];
  email: string;
  activeRole?: UserRole;
  familyId?: string;
  tokenType?: TTokenType;
}

export interface IDecodedToken extends ITokenPayload, JwtPayload {
  iat: number;
  exp: number;
}
