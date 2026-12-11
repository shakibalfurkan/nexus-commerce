import { describe, it, expect, vi, beforeEach } from "vitest";

const store = new Map<string, string>();

vi.mock("../src/lib/redis.js", () => ({
  redis: {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    setex: vi.fn(async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
    }),
    incr: vi.fn(async (key: string) => {
      const next = Number(store.get(key) ?? 0) + 1;
      store.set(key, String(next));
      return next;
    }),
  },
}));

vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { rateLimiter } from "../src/middlewares/rateLimiter.js";

const request = (ip: string, email: string) =>
  ({
    headers: { "x-forwarded-for": ip },
    body: { email },
  }) as never;

describe("login rate limiting", () => {
  beforeEach(() => store.clear());

  it("limits per email even when the client IP changes", async () => {
    const limiter = rateLimiter({
      maxRequests: 1,
      windowSeconds: 60,
      route: "login-test",
      perEmail: true,
    });

    const firstNext = vi.fn();
    await limiter(request("1.1.1.1", "User@Example.com"), {} as never, firstNext);
    expect(firstNext).toHaveBeenCalledWith();

    const secondNext = vi.fn();
    await limiter(request("2.2.2.2", " user@example.com "), {} as never, secondNext);
    expect(secondNext).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 429 }),
    );
  });
});
