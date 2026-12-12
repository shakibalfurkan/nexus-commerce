import type { NextFunction, Request, Response } from "express";
import { AppError } from "@nexus/errors";
import logger from "../utils/logger.js";
import { redis } from "../lib/redis.js";

interface RateLimiterOptions {
  windowSeconds?: number;
  maxRequests?: number;
  route: string;
  prefix?: string;
  /** Key the limit by authenticated user id instead of IP (e.g. reviews). */
  perUser?: boolean;
}

/**
 * Sliding-window limiter on Redis (keys `catalog:rl:<route>:<subject>`,
 * always TTL'd). Adapted from identity-service with the documented
 * behaviour restored: on ANY Redis failure it logs and FAILS OPEN —
 * rate limiting is a protective layer, never a security boundary, so a
 * transient Redis issue must not block core traffic (AGENTS.md).
 */
export function rateLimiter(opts: RateLimiterOptions) {
  const { windowSeconds = 60, maxRequests = 10, prefix = "catalog:rl", route, perUser = false } = opts;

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
