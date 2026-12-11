import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";

import { AppError } from "@nexus/errors";
import logger from "../utils/logger.js";
import { redis } from "../lib/redis.js";

interface RateLimiterOptions {
  windowSeconds?: number;
  maxRequests?: number;
  route: string;
  prefix?: string;
  /**
   * Apply the same limit to the submitted email in addition to the client IP.
   * Login routes use this so rotating IPs cannot bypass the per-account limit.
   */
  perEmail?: boolean;
}

const inMemoryStore = new Map<string, { count: number; resetAt: number }>();

function buildKeys(
  req: Request,
  prefix: string,
  route: string,
  perEmail: boolean,
): string[] {
  const clientIp = req.headers["x-forwarded-for"] ?? "unknown";
  const keys = [`${prefix}:${route}:ip:${clientIp}`];

  if (perEmail) {
    const rawEmail =
      typeof req.body?.email === "string" ? req.body.email : "";
    // Hash the email: Redis keys must not carry PII.
    const emailKey = crypto
      .createHash("sha256")
      .update(rawEmail.trim().toLowerCase())
      .digest("hex");
    keys.push(`${prefix}:${route}:email:${emailKey}`);
  }

  return keys;
}

export function rateLimiter(opts: RateLimiterOptions) {
  const {
    windowSeconds = 60,
    maxRequests = 10,
    prefix = "identity:rl",
    route,
    perEmail = false,
  } = opts;

  return async (req: Request, _res: Response, next: NextFunction) => {
    const keys = buildKeys(req, prefix, route, perEmail);
    const now = Date.now();

    try {
      // Try Redis first
      const counts = await Promise.all(keys.map((key) => redis.get(key)));

      if (
        counts.some((current) => current && Number(current) >= maxRequests)
      ) {
        throw new AppError(429, `Too many requests. Try again later.`);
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
      // If Redis failed, fall back to in-memory store
      if (err instanceof AppError) {
        next(err);
        return;
      }

      logger.warn(
        `[RateLimiter] Redis unavailable — falling back to in-memory store`,
      );

      for (const key of keys) {
        const entry = inMemoryStore.get(key);
        if (entry && entry.resetAt > now && entry.count >= maxRequests) {
          next(new AppError(429, `Too many requests. Try again later.`));
          return;
        }
      }

      for (const key of keys) {
        const entry = inMemoryStore.get(key);
        if (entry && entry.resetAt > now) {
          entry.count += 1;
        } else {
          inMemoryStore.set(key, {
            count: 1,
            resetAt: now + windowSeconds * 1000,
          });
        }
      }

      next();
    }
  };
}
