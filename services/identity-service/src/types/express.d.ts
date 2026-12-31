import type { UserRoles } from "../generated/prisma/enums.js";
import type { TClientSurface } from "../config/clientSurfaces.js";
import type { UserResponseDTO } from "../modules/users/user.dto.js";

type TUser = {
  id: string;
  email: string;
  role: UserRoles;
};

declare global {
  namespace Express {
    interface Request {
      user?: TUser;
      /** Active account row loaded by requireActiveAccount (avoids duplicate DB reads). */
      activeAccount?: UserResponseDTO;
      requestId: string;
      /** Surface-owned auth route; set by route middleware, never from client input. */
      clientSurface?: TClientSurface;
      /** Parsed query values stashed by validateRequest (Express 5 req.query is read-only). */
      validatedQuery?: Record<string, unknown>;
    }
  }
}

export {};
