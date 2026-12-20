import type { Request, RequestHandler, Response, NextFunction } from "express";
import { AppError } from "@nexus/errors";
import { hashSha256Hex } from "./crypto.js";

export interface IRateLimiterRedis {
  get(key: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  setex(key: string, seconds: number, value: string): Promise<unknown>;
}

export interface IRateLimiterLogger {
  warn: (message: string, meta?: unknown) => unknown;
}

export interface ICreateRateLimiterOptions {
  /** Null disables limiting (dev/test without Redis) and fails open. */
  redis: IRateLimiterRedis | null;
  logger: IRateLimiterLogger;
  /** Service-scoped Redis key prefix, e.g. `order:rl`. */
  prefix: string;
  /** Defaults preserved from each service's historical limiter. */
  defaultWindowSeconds?: number;
  defaultMaxRequests?: number;
}

export interface IRateLimiterOptions {
  windowSeconds?: number;
  maxRequests?: number;
  route: string;
  prefix?: string;
  /** Key by authenticated user id instead of IP. */
  perUser?: boolean;
  /** Limit the submitted email in addition to the client IP. */
  perEmail?: boolean;
}

type TRequestWithUser = Request & {
  user?: { id?: string };
  body?: { email?: unknown };
};

function clientIp(req: Request): string {
  const header = req.headers["x-forwarded-for"];
  const raw = Array.isArray(header) ? header[0] : header;
  const forwarded = raw?.split(",")[0]?.trim();
  return forwarded || req.ip || "unknown";
}

function buildKeys(
  req: TRequestWithUser,
  prefix: string,
  route: string,
  perUser: boolean,
  perEmail: boolean,
): string[] {
  const ip = clientIp(req);

  if (perEmail) {
    const email =
      typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    // Hash the email: Redis keys must not carry PII.
    return [
      `${prefix}:${route}:ip:${ip}`,
      `${prefix}:${route}:email:${hashSha256Hex(email)}`,
    ];
  }

  const subject = perUser ? (req.user?.id ?? ip) : ip;
  return [`${prefix}:${route}:${subject}`];
}

/**
 * Sliding-window limiter backed by Redis, always TTL'd. Fails OPEN on Redis
 * errors: rate limiting is a protective layer, not a security boundary, so a
 * transient Redis outage must not block core traffic (AGENTS.md).
 */
export function createRateLimiter(
  client: ICreateRateLimiterOptions,
): (options: IRateLimiterOptions) => RequestHandler {
  return (options: IRateLimiterOptions): RequestHandler => {
    const {
      windowSeconds = client.defaultWindowSeconds ?? 60,
      maxRequests = client.defaultMaxRequests ?? 10,
      prefix = client.prefix,
      route,
      perUser = false,
      perEmail = false,
    } = options;

    return async (
      req: Request,
      _res: Response,
      next: NextFunction,
    ): Promise<void> => {
      const redis = client.redis;
      if (!redis) {
        next();
        return;
      }

      const keys = buildKeys(
        req as TRequestWithUser,
        prefix,
        route,
        perUser,
        perEmail,
      );

      try {
        const counts = await Promise.all(keys.map((key) => redis.get(key)));

        if (
          counts.some((current) => current && Number(current) >= maxRequests)
        ) {
          next(new AppError(429, "Too many requests. Try again later."));
          return;
        }

        await Promise.all(
          keys.map((key, index) =>
            counts[index]
              ? redis.incr(key)
              : redis.setex(key, windowSeconds, "1"),
          ),
        );

        next();
      } catch (err) {
        client.logger.warn("[RateLimiter] Redis unavailable — failing open", {
          route,
          error: err instanceof Error ? err.message : String(err),
        });
        next();
      }
    };
  };
}
