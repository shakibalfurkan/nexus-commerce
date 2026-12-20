import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { createRateLimiter, type IRateLimiterRedis } from "../src/rateLimiter.js";

function makeRedis() {
  const store = new Map<string, string>();
  const ttl = new Map<string, number>();
  const redis: IRateLimiterRedis = {
    get: vi.fn(async (key) => store.get(key) ?? null),
    incr: vi.fn(async (key) => {
      const next = Number(store.get(key) ?? 0) + 1;
      store.set(key, String(next));
      return next;
    }),
    setex: vi.fn(async (key, seconds, value) => {
      store.set(key, value);
      ttl.set(key, seconds);
    }),
  };
  return { redis, store, ttl };
}

type Captured = { error?: unknown };

function run(
  handler: (req: Request, res: Response, next: NextFunction) => unknown,
  req: Record<string, unknown>,
): Promise<Captured> {
  return new Promise((resolve) => {
    void handler(req as unknown as Request, {} as Response, (err?: unknown) =>
      resolve({ error: err }),
    );
  });
}

describe("createRateLimiter", () => {
  it("allows under the limit, blocks at the limit, and sets TTLs", async () => {
    const { redis, ttl } = makeRedis();
    const limiter = createRateLimiter({
      redis,
      logger: { warn: vi.fn() },
      prefix: "test:rl",
      defaultMaxRequests: 2,
      defaultWindowSeconds: 60,
    });
    const middleware = limiter({ route: "login" });
    const req = { ip: "1.2.3.4", headers: {}, body: {} };

    expect((await run(middleware, req)).error).toBeUndefined();
    expect((await run(middleware, req)).error).toBeUndefined();
    expect((await run(middleware, req)).error).toMatchObject({
      statusCode: 429,
    });
    expect(ttl.get("test:rl:login:1.2.3.4")).toBe(60);
  });

  it("hashes per-email keys instead of storing raw emails", async () => {
    const { redis, store } = makeRedis();
    const limiter = createRateLimiter({
      redis,
      logger: { warn: vi.fn() },
      prefix: "test:rl",
    });
    const middleware = limiter({ route: "login", perEmail: true });
    await run(middleware, {
      ip: "1.2.3.4",
      headers: {},
      body: { email: "User@Example.com" },
    });

    const keys = [...store.keys()];
    expect(keys).toHaveLength(2);
    expect(keys.some((key) => key.includes("user@example.com"))).toBe(false);
    expect(keys.some((key) => key.includes("email:"))).toBe(true);
  });

  it("fails open and logs when Redis throws", async () => {
    const logger = { warn: vi.fn() };
    const limiter = createRateLimiter({
      redis: {
        get: vi.fn(async () => {
          throw new Error("redis down");
        }),
        incr: vi.fn(),
        setex: vi.fn(),
      },
      logger,
      prefix: "test:rl",
    });
    const middleware = limiter({ route: "login" });
    const result = await run(middleware, { ip: "1.2.3.4", headers: {} });
    expect(result.error).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});
