import type { UserRoles } from "../generated/prisma/enums.js";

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
      /** Parsed query values stashed by validateRequest (Express 5 req.query is read-only). */
      validatedQuery?: Record<string, unknown>;
    }
  }
}

export {};
