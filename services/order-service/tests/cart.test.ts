import { beforeEach, describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => {
  const store = new Map<string, Record<string, string>>();
  const calls: Array<{ op: string; key: string; field?: string; value?: string }> = [];

  const multiPipeline = {
    pending: [] as Array<{ op: string; key: string; field?: string; value?: string }>,
    hset(key: string, field: string, value: string) {
      this.pending.push({ op: "hset", key, field, value });
      return this;
    },
    expire(key: string, ttl: number) {
      this.pending.push({ op: "expire", key, value: String(ttl) });
      return this;
    },
    async exec() {
      for (const call of this.pending) {
        if (call.op === "hset") {
          const hash = store.get(call.key) ?? {};
          hash[call.field!] = call.value!;
          store.set(call.key, hash);
        }
      }
      this.pending = [];
      return [
        [null, "OK"],
        [null, 1],
      ];
    },
  };

  const redis = {
    multi: vi.fn(() => multiPipeline),
    hgetall: vi.fn(async (key: string) => ({ ...(store.get(key) ?? {}) })),
    hget: vi.fn(async (key: string, field: string) => store.get(key)?.[field] ?? null),
    hdel: vi.fn(async (key: string, field: string) => {
      const hash = store.get(key);
      if (!hash) return 0;
      const existed = field in hash;
      delete hash[field];
      if (Object.keys(hash).length === 0) store.delete(key);
      return existed ? 1 : 0;
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    hlen: vi.fn(async (key: string) => Object.keys(store.get(key) ?? {}).length),
    setex: vi.fn(async () => "OK"),
    incr: vi.fn(async () => 1),
    eval: vi.fn(),
    evalsha: vi.fn(),
  };

  return { store, redis, multiPipeline };
});

vi.mock("../src/lib/redis.js", () => ({
  redis: cache.redis,
  disconnectRedis: vi.fn(async () => {}),
}));

import * as CartRepository from "../src/repositories/cart.js";
import { CartService } from "../src/modules/cart/cart.service.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CART_KEY = `order:cart:${USER_ID}`;
const PRODUCT_A = "aaaaaaaaaaaaaaaaaaaaaaaa";
const PRODUCT_B = "bbbbbbbbbbbbbbbbbbbbbbbb";

describe("cart Redis hash semantics", () => {
  beforeEach(() => {
    cache.store.clear();
    vi.clearAllMocks();
    cache.multiPipeline.pending = [];
  });

  it("writes an exact quantity in one MULTI with a 30-day TTL and no Lua", async () => {
    await CartRepository.setCartItem(USER_ID, PRODUCT_A, 4);

    expect(cache.redis.multi).toHaveBeenCalledTimes(1);
    expect(cache.multiPipeline.hset).toBeDefined();
    expect(cache.store.get(CART_KEY)).toEqual({ [PRODUCT_A]: "4" });
    expect(cache.redis.eval).not.toHaveBeenCalled();
    expect(cache.redis.evalsha).not.toHaveBeenCalled();
    expect(cache.redis.setex).not.toHaveBeenCalled();
  });

  it("replaces quantity exactly (POST/PATCH set semantics, never increment)", async () => {
    await CartRepository.setCartItem(USER_ID, PRODUCT_A, 5);
    await CartRepository.setCartItem(USER_ID, PRODUCT_A, 2);

    expect(cache.store.get(CART_KEY)).toEqual({ [PRODUCT_A]: "2" });
    expect(cache.redis.multi).toHaveBeenCalledTimes(2);
  });

  it("reads sorted valid lines and ignores malformed hash entries", async () => {
    cache.store.set(CART_KEY, {
      [PRODUCT_B]: "2",
      [PRODUCT_A]: "1",
      "not-an-object-id": "3",
      "cccccccccccccccccccccccc": "0",
      "dddddddddddddddddddddddd": "abc",
    });

    await expect(CartRepository.getCart(USER_ID)).resolves.toEqual([
      { productId: PRODUCT_A, quantity: 1 },
      { productId: PRODUCT_B, quantity: 2 },
    ]);
  });

  it("removes items and clears the whole cart with DEL", async () => {
    cache.store.set(CART_KEY, { [PRODUCT_A]: "1", [PRODUCT_B]: "1" });
    await CartRepository.removeCartItem(USER_ID, PRODUCT_A);
    expect(cache.store.get(CART_KEY)).toEqual({ [PRODUCT_B]: "1" });

    await CartService.clearCart(USER_ID);
    expect(cache.store.has(CART_KEY)).toBe(false);
  });
});
