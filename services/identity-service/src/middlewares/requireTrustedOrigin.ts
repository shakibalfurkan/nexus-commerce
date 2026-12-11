import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "@nexus/errors";
import config from "../config/index.js";

/**
 * CSRF guard for cookie-authenticated, state-changing requests.
 *
 * SameSite is deliberately `none` in production because the dashboards call
 * the gateway cross-site, so the cookie alone cannot prove a request came from
 * our UI. Every unsafe method that carries an auth cookie must therefore
 * present an `Origin` that belongs to a known frontend. Requests authenticated
 * with a body token (the SSR storefront) never send auth cookies and are
 * unaffected.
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
