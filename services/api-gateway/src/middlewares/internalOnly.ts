import type { Request, Response, NextFunction } from "express";
import { NotFoundError } from "@nexus/errors";
import logger from "../utils/logger.js";

/**
 * Service-to-service endpoints are HMAC-signed and have no user session, so
 * they must never be reachable from outside the cluster. Express mounts the
 * gateway proxy under the service prefix and strips it before this middleware
 * runs, so internal routes appear as `/api/v1/internal/...` here regardless
 * of the service.
 *
 * A 404 is returned deliberately: the gateway must not confirm that an
 * internal endpoint exists.
 */
const INTERNAL_PATH_PATTERN = /^\/api\/v1\/internal(\/|$)/i;

export const blockInternalOnlyPaths = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!INTERNAL_PATH_PATTERN.test(req.path)) {
    next();
    return;
  }

  logger.warn({
    message: "Blocked internal-only endpoint at the gateway",
    method: req.method,
    path: req.originalUrl,
    ip: req.ip,
  });

  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
};
