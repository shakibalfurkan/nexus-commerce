import type { NextFunction, Request, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "@nexus/errors";
import config from "../config/index.js";
import verifyToken from "../utils/token/verifyToken.js";
import type { UserRole } from "../utils/token/tokenTypes.js";

/**
 * Verifies identity-service access tokens (cookie or Bearer). Order-service
 * never issues tokens; the session's active role is the role gate.
 */
export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const token =
    req.cookies?.accessToken || req.headers.authorization?.split(" ")[1];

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

/** Role gate on the session's active role. */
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
