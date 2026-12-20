import type { UserRole } from "../utils/token/tokenTypes.js";

type TUser = {
  id: string;
  email: string;
  role: UserRole;
};

/** Parsed query values stashed by validateRequest (Express 5 req.query is read-only). */
type TValidatedQuery = Record<string, unknown>;

declare global {
  namespace Express {
    interface Request {
      user?: TUser;
      requestId: string;
      validatedQuery?: TValidatedQuery;
      rawBody?: Buffer;
      idempotencyKey?: string;
    }
  }
}

export {};
