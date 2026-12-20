import { ServiceUnavailableError } from "@nexus/errors";
import { redis } from "../lib/redis.js";
import logger from "../utils/logger.js";

/**
 * Cart persistence: one Redis hash per user (`order:cart:<userId>`) mapping
 * productId -> quantity. Always TTL'd (refreshed on writes). No Lua: each
 * mutation is a single HSET/HDEL plus TTL refresh via MULTI, and callers set
 * an exact quantity rather than incrementing a read-modify-write value.
 */
const CART_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const CART_KEY_PREFIX = "order:cart";

export interface CartLine {
  productId: string;
  quantity: number;
}

function cartKey(userId: string): string {
  return `${CART_KEY_PREFIX}:${userId}`;
}

function cartUnavailable(cause?: unknown): ServiceUnavailableError {
  logger.error("Cart Redis operation failed — failing closed", {
    error: cause instanceof Error ? cause.message : String(cause),
  });
  return new ServiceUnavailableError(
    "Cart storage is temporarily unavailable",
    "CART_UNAVAILABLE",
  );
}

function parseCartLine(productId: string, raw: string): CartLine | null {
  if (!/^[a-f0-9]{24}$/.test(productId)) return null;
  if (!/^\d{1,2}$/.test(raw)) return null;
  const quantity = Number(raw);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    return null;
  }
  return { productId, quantity };
}

export async function getCart(userId: string): Promise<CartLine[]> {
  if (!redis) throw cartUnavailable("REDIS_DATABASE_URL is not configured");
  let raw: Record<string, string>;
  try {
    raw = await redis.hgetall(cartKey(userId));
  } catch (error) {
    throw cartUnavailable(error);
  }

  const lines: CartLine[] = [];
  for (const [productId, quantity] of Object.entries(raw)) {
    const parsed = parseCartLine(productId, quantity);
    if (parsed) {
      lines.push(parsed);
    } else {
      logger.warn("Ignoring malformed cart hash entry");
    }
  }
  // Stable order keeps cart responses and catalog batches deterministic.
  return lines.sort((a, b) => a.productId.localeCompare(b.productId));
}

export async function getCartItemQuantity(
  userId: string,
  productId: string,
): Promise<number | null> {
  if (!redis) throw cartUnavailable("REDIS_DATABASE_URL is not configured");
  try {
    const raw = await redis.hget(cartKey(userId), productId);
    if (raw === null) return null;
    return parseCartLine(productId, raw)?.quantity ?? null;
  } catch (error) {
    throw cartUnavailable(error);
  }
}

export async function setCartItem(
  userId: string,
  productId: string,
  quantity: number,
): Promise<void> {
  if (!redis) throw cartUnavailable("REDIS_DATABASE_URL is not configured");
  try {
    const results = await redis
      .multi()
      .hset(cartKey(userId), productId, String(quantity))
      .expire(cartKey(userId), CART_TTL_SECONDS)
      .exec();
    if (!results) {
      throw new Error("Redis transaction was aborted");
    }
    for (const [error] of results) {
      if (error) throw error;
    }
  } catch (error) {
    throw cartUnavailable(error);
  }
}

export async function removeCartItem(
  userId: string,
  productId: string,
): Promise<void> {
  if (!redis) throw cartUnavailable("REDIS_DATABASE_URL is not configured");
  try {
    // Redis removes a hash key automatically once its last field is deleted.
    await redis.hdel(cartKey(userId), productId);
  } catch (error) {
    throw cartUnavailable(error);
  }
}

export async function clearCart(userId: string): Promise<void> {
  if (!redis) throw cartUnavailable("REDIS_DATABASE_URL is not configured");
  try {
    await redis.del(cartKey(userId));
  } catch (error) {
    throw cartUnavailable(error);
  }
}

export async function countCartItems(userId: string): Promise<number> {
  if (!redis) throw cartUnavailable("REDIS_DATABASE_URL is not configured");
  try {
    return await redis.hlen(cartKey(userId));
  } catch (error) {
    throw cartUnavailable(error);
  }
}
