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

/**
 * Per-surface access cookies. The token's `surface` claim must match the
 * cookie name it arrived in so a session minted for one surface can never
 * authenticate another.
 */
const SURFACE_ACCESS_COOKIES = [
  { name: "customer_access", surface: "customer-web" },
  { name: "seller_access", surface: "seller-web" },
  { name: "admin_access", surface: "admin-web" },
] as const;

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
    const cookies = (req as TRequestWithCookies).cookies;
    const requestedClientType = req.headers["x-client-type"];
    const clientSurface = Array.isArray(requestedClientType)
      ? requestedClientType[0]
      : requestedClientType;
    const matchedSurfaceEntry = clientSurface
      ? SURFACE_ACCESS_COOKIES.find((entry) => entry.surface === clientSurface)
      : undefined;

    // When a proxy identifies the surface via X-Client-Type, read only that
    // surface's cookie so sibling dashboards sharing a host (e.g. localhost
    // on different ports) cannot shadow each other. Fall back to scanning all
    // surface cookies only when no known surface header is present.
    const cookieEntry = matchedSurfaceEntry
      ? cookies?.[matchedSurfaceEntry.name]
        ? matchedSurfaceEntry
        : undefined
      : SURFACE_ACCESS_COOKIES.find((entry) => Boolean(cookies?.[entry.name]));
    const token =
      (cookieEntry ? cookies?.[cookieEntry.name] : undefined) ||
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

    if (cookieEntry && decoded.surface !== cookieEntry.surface) {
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
