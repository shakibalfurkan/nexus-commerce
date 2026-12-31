import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";
import config from "../config/index.js";
import { UnauthorizedError } from "@nexus/errors";
import {
  createAuthMiddleware,
  type IAuthMiddleware,
} from "@nexus/service-kit";
import { requireActiveAccount as loadActiveAccount } from "../modules/users/activeAccount.js";

const auth = createAuthMiddleware({
  accessTokenSecret: config.jwt.access_token_secret,
  issuer: config.jwt.issuer,
  audience: config.jwt.audience,
});

/**
 * Verifies identity-service access tokens (cookie or Bearer) and gates on the
 * session's active role. Implementation lives in `@nexus/service-kit` so every
 * service verifies tokens identically.
 */
export const authenticate: RequestHandler = auth.authenticate;
export const requireRole: IAuthMiddleware["requireRole"] = auth.requireRole;

/**
 * Fresh account-state gate for authenticated endpoints where a live access
 * token must not outlive a suspension or deletion (admin moderation, account
 * deletion). Reads the current user row and rejects suspended/deleted
 * accounts; the session's active role must still be present on the account.
 * JWT claims remain minimal — no account state is baked into tokens.
 */
export function requireActiveAccount() {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const user = await loadActiveAccount(req.user!.id);

    if (!user.role.includes(req.user!.role)) {
      throw new UnauthorizedError("Invalid account");
    }

    req.user = { id: user.id, email: user.email, role: req.user!.role };
    req.activeAccount = user;
    next();
  };
}
