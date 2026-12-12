import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "@nexus/errors";
import config from "../config/index.js";

/**
 * Copied from identity-service: CSRF guard for cookie-authenticated,
 * state-changing requests. SameSite=None in production (cross-site
 * dashboards) means the cookie alone cannot prove same-origin intent, so
 * unsafe cookie-carrying requests must present a trusted Origin.
 */
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const normalizeOrigin = (origin: string): string =>
  origin.trim().replace(/\/+$/, "");

const trustedOrigins = new Set(
  [
    ...config.allowed_origins,
    config.customer_client_url,
    config.seller_client_url,
    config.admin_client_url,
  ]
    .filter((origin): origin is string => Boolean(origin))
    .map(normalizeOrigin),
);

const sendsAuthCookie = (req: Request): boolean =>
  Boolean(req.cookies?.accessToken || req.cookies?.refreshToken);

export function requireTrustedOrigin(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (!UNSAFE_METHODS.has(req.method) || !sendsAuthCookie(req)) {
    next();
    return;
  }

  const origin = req.headers.origin;

  if (
    typeof origin !== "string" ||
    !trustedOrigins.has(normalizeOrigin(origin))
  ) {
    throw new ForbiddenError("Request origin is not allowed");
  }

  next();
}
