import type { JwtPayload } from "jsonwebtoken";
import type { UserRoles } from "../../generated/prisma/enums.js";

/** Token kinds this service signs and verifies. */
export type TTokenType = "access" | "refresh";

/** Claims carried by every JWT issued by identity-service. */
export interface ITokenPayload {
  id: string;
  role: UserRoles[];
  email: string;
  activeRole?: UserRoles;
  familyId?: string;
  tokenType?: TTokenType;
}

export interface IDecodedToken extends ITokenPayload, JwtPayload {
  iat: number;
  exp: number;
}
