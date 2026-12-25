import type { UserRoles } from "../generated/prisma/enums.js";
import type { TClientSurface } from "../config/clientSurfaces.js";

type TUser = {
  id: string;
  email: string;
  role: UserRoles;
};

declare global {
  namespace Express {
    interface Request {
      user?: TUser;
      requestId: string;
      /** Surface-owned auth route; set by route middleware, never from client input. */
      clientSurface?: TClientSurface;
      /** Parsed query values stashed by validateRequest (Express 5 req.query is read-only). */
      validatedQuery?: Record<string, unknown>;
    }
  }
}

export {};
