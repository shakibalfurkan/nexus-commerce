import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@nexus/errors";

const mocks = vi.hoisted(() => ({
  redis: {
    get: vi.fn(),
    setex: vi.fn(),
    incr: vi.fn(),
  },
}));

vi.mock("../src/lib/redis.js", () => ({
  redis: mocks.redis,
  disconnectRedis: vi.fn(async () => {}),
}));

import { rateLimiter } from "../src/middlewares/rateLimiter.js";

function fakeReq(overrides: Record<string, unknown> = {}): Request {
  return {
    ip: "203.0.113.10",
    headers: {},
    ...overrides,
  } as unknown as Request;
}

const res = {} as Response;

describe("order-service rate limiter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redis.setex.mockResolvedValue("OK");
    mocks.redis.incr.mockResolvedValue(1);
  });

  it("fails OPEN when Redis errors and still lets the request through", async () => {
    mocks.redis.get.mockRejectedValue(new Error("redis down"));
    const next = vi.fn();

    await rateLimiter({
      route: "checkout",
      maxRequests: 2,
      windowSeconds: 60,
      perUser: true,
    })(fakeReq({ user: { id: "user-1" } }), res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it("starts a TTL'd window on the first request and increments within it", async () => {
    const next = vi.fn();
    const middleware = rateLimiter({
      route: "checkout",
      maxRequests: 2,
      windowSeconds: 60,
    });

    mocks.redis.get.mockResolvedValueOnce(null);
    await middleware(fakeReq(), res, next);
    expect(mocks.redis.setex).toHaveBeenCalledWith(
      "order:rl:checkout:203.0.113.10",
      60,
      "1",
    );
    expect(next).toHaveBeenCalledWith();

    next.mockClear();
    mocks.redis.get.mockResolvedValueOnce("1");
    await middleware(fakeReq(), res, next);
    expect(mocks.redis.incr).toHaveBeenCalledWith(
      "order:rl:checkout:203.0.113.10",
    );
    expect(next).toHaveBeenCalledWith();
  });

  it("rejects over-limit requests with a 429 AppError without calling next() cleanly", async () => {
    mocks.redis.get.mockResolvedValue("2");
    const next = vi.fn();

    await rateLimiter({
      route: "checkout",
      maxRequests: 2,
      windowSeconds: 60,
    })(fakeReq(), res, next);

    expect(next).toHaveBeenCalledOnce();
    const error = next.mock.calls[0]![0];
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(429);
    expect(mocks.redis.incr).not.toHaveBeenCalled();
  });

  it("keys per authenticated user when perUser is enabled", async () => {
    mocks.redis.get.mockResolvedValue(null);
    const next = vi.fn();

    await rateLimiter({
      route: "list-orders",
      maxRequests: 5,
      perUser: true,
    })(fakeReq({ user: { id: "user-42" } }), res, next);

    expect(mocks.redis.setex).toHaveBeenCalledWith(
      "order:rl:list-orders:user-42",
      60,
      "1",
    );
  });
});
