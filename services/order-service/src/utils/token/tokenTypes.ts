import type { JwtPayload } from "jsonwebtoken";

/** Roles identity-service can mint; mirrored locally (no Prisma enums here). */
export type UserRole = "SUPER_ADMIN" | "ADMIN" | "SELLER" | "CUSTOMER";

export type TTokenType = "access" | "refresh";

/** Claims carried by every JWT issued by identity-service. */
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
