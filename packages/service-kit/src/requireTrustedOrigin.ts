import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ForbiddenError } from "@nexus/errors";

export interface IRequireTrustedOriginOptions {
  trustedOrigins: readonly (string | null | undefined)[];
}

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const normalizeOrigin = (origin: string): string =>
  origin.trim().replace(/\/+$/, "");

type TRequestWithAuthCookies = Request & {
  cookies?: Record<string, string | undefined>;
};

const AUTH_COOKIE_NAMES = [
  "customer_access",
  "customer_refresh",
  "seller_access",
  "seller_refresh",
  "admin_access",
  "admin_refresh",
] as const;

const sendsAuthCookie = (req: Request): boolean => {
  const cookies = (req as TRequestWithAuthCookies).cookies;
  return AUTH_COOKIE_NAMES.some((name) => Boolean(cookies?.[name]));
};

/**
 * CSRF guard for cookie-authenticated, state-changing requests. A request
 * carrying an auth cookie with an unsafe method must present an `Origin` from
 * one of the configured frontend origins. Body-token callers (the SSR
 * storefront) never send auth cookies and are unaffected.
 */
export function createRequireTrustedOrigin(
  options: IRequireTrustedOriginOptions,
): RequestHandler {
  const trustedOrigins = new Set(
    options.trustedOrigins
      .filter((origin): origin is string => Boolean(origin))
      .map(normalizeOrigin),
  );

  return (req: Request, _res: Response, next: NextFunction): void => {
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

    // Second browser signal: a cross-site fetch must never be treated as a
    // trusted-origin mutation, even if a proxy forwards a misleading Origin.
    const secFetchSite = req.headers["sec-fetch-site"];
    const fetchSite = Array.isArray(secFetchSite)
      ? secFetchSite[0]
      : secFetchSite;
    if (typeof fetchSite === "string" && fetchSite.toLowerCase() === "cross-site") {
      throw new ForbiddenError("Request origin is not allowed");
    }

    next();
  };
}
