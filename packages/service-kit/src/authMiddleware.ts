import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "@nexus/errors";
import { verifyToken } from "./verifyToken.js";
import type { UserRole } from "./tokenTypes.js";

export interface IAuthMiddlewareOptions {
  accessTokenSecret: string;
  issuer?: string | undefined;
  audience?: string | undefined;
}

type TRequestWithUser = Request & {
  user?: { id: string; email: string; role: UserRole };
};

type TRequestWithCookies = Request & {
  cookies?: Record<string, string>;
};

export interface IAuthMiddleware {
  authenticate: RequestHandler;
  requireRole: (...allowedRoles: UserRole[]) => RequestHandler;
}

/**
 * Shared access-token guard for every service. `authenticate` reads the cookie
 * or Bearer token and sets `req.user` from the session's active role;
 * `requireRole` gates on that active role. Services compose their own
 * DB-backed checks (for example identity's `requireActiveAccount`) on top.
 */
export function createAuthMiddleware(
  options: IAuthMiddlewareOptions,
): IAuthMiddleware {
  const authenticate: RequestHandler = (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void => {
    const token =
      (req as TRequestWithCookies).cookies?.accessToken ||
      req.headers.authorization?.split(" ")[1];

    if (!token) {
      throw new UnauthorizedError("You are not authorized!");
    }

    const decoded = verifyToken(
      token,
      options.accessTokenSecret,
      "access",
      { issuer: options.issuer, audience: options.audience },
    );

    if (!decoded.activeRole) {
      throw new UnauthorizedError("Invalid access token");
    }

    (req as TRequestWithUser).user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.activeRole,
    };
    next();
  };

  const requireRole = (...allowedRoles: UserRole[]): RequestHandler => {
    return (req: Request, _res: Response, next: NextFunction): void => {
      const activeRole = (req as TRequestWithUser).user?.role;

      if (!activeRole || !allowedRoles.includes(activeRole)) {
        throw new ForbiddenError(
          "You do not have permission to perform this action",
        );
      }

      next();
    };
  };

  return { authenticate, requireRole };
}
