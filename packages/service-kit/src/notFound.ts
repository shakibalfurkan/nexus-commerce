import type { NextFunction, Request, RequestHandler, Response } from "express";
import { NotFoundError } from "@nexus/errors";

export interface INotFoundLogger {
  warn(meta: Record<string, unknown>): unknown;
}

/**
 * Builds the terminal 404 handler. When a logger is supplied, unknown routes
 * are also recorded with method/path/ip for gateway-level observability.
 */
export function createNotFoundHandler(
  logger?: INotFoundLogger,
): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    logger?.warn({
      message: "Route not found",
      path: req.originalUrl,
      method: req.method,
      ip: req.ip,
    });

    next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
  };
}

const notFoundHandler: RequestHandler = createNotFoundHandler();

export default notFoundHandler;
