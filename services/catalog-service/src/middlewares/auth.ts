import type { NextFunction, Request, Response } from "express";
import config from "../config/index.js";
import { ForbiddenError, UnauthorizedError } from "@nexus/errors";
import verifyToken from "../utils/token/verifyToken.js";
import type { UserRole } from "../utils/token/tokenTypes.js";

/**
 * Verifies identity-service access tokens (cookie or Bearer) exactly like
 * identity-service itself does; catalog-service never issues tokens.
 */
export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const token =
    req.cookies.accessToken || req.headers.authorization?.split(" ")[1];

  if (!token) {
    throw new UnauthorizedError("You are not authorized!");
  }

  const decoded = verifyToken(token, config.jwt.access_token_secret, "access");

  if (!decoded.activeRole) {
    throw new UnauthorizedError("Invalid access token");
  }

  req.user = {
    id: decoded.id,
    email: decoded.email,
    role: decoded.activeRole,
  };
  next();
}

/**
 * Role gate on the session's ACTIVE role (the surface the user signed in
 * with), so a customer-app session can never satisfy a seller/admin route.
 */
export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const activeRole = req.user?.role;

    if (!activeRole || !allowedRoles.includes(activeRole)) {
      throw new ForbiddenError(
        "You do not have permission to perform this action",
      );
    }

    next();
  };
}
