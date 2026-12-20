import type { Request, Response, NextFunction } from "express";
import { AppError } from "@nexus/errors";
import logger from "../utils/logger.js";
import { redis } from "../lib/redis.js";

interface RateLimiterOptions {
  windowSeconds?: number;
  maxRequests?: number;
  route: string;
  prefix?: string;
  /** Key the limit by authenticated user id instead of IP. */
  perUser?: boolean;
}

/**
 * Sliding-window limiter backed by Redis (`order:rl:<route>:<subject>`, always
 * TTL'd). Fails OPEN on any Redis failure: rate limiting is a protective layer,
 * never a security boundary, so a transient Redis outage must not block cart,
 * checkout or payment traffic (AGENTS.md).
 */
export function rateLimiter(opts: RateLimiterOptions) {
  const {
    windowSeconds = 60,
    maxRequests = 30,
    prefix = "order:rl",
    route,
    perUser = false,
  } = opts;

  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!redis) return next();

    const subject = perUser
      ? (req.user?.id ?? req.ip ?? "unknown")
      : (req.ip ?? "unknown");
    const key = `${prefix}:${route}:${subject}`;

    try {
      const current = await redis.get(key);
      if (current && Number(current) >= maxRequests) {
        return next(new AppError(429, "Too many requests. Try again later."));
      }
      if (current) {
        await redis.incr(key);
      } else {
        await redis.setex(key, windowSeconds, "1");
      }
      return next();
    } catch (err) {
      logger.warn("[RateLimiter] Redis unavailable — failing open", {
        route,
        error: err instanceof Error ? err.message : String(err),
      });
      return next();
    }
  };
}
