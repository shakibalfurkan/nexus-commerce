import { z } from "zod";
import { BadRequestError, ServiceUnavailableError } from "@nexus/errors";
import config from "../config/index.js";
import { hmacSha256Hex } from "../utils/crypto.js";
import logger from "../utils/logger.js";
import { CircuitBreaker } from "../resilience/circuitBreaker.js";
import { retryWithBackoff } from "../resilience/retry.js";

/**
 * Signed client for catalog-service's internal product-snapshot batch.
 *
 * Prices and product/shop visibility always come from this fresh snapshot at
 * cart/checkout time — order-service never trusts client-supplied price or
 * seller data. Fails closed (503) when catalog is unreachable or returns a
 * malformed/inconsistent payload.
 */

const REQUEST_TIMEOUT_MS = 3000;
const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 50;
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_RESET_TIMEOUT_MS = 30_000;
const MAX_BATCH_SIZE = 100;
const PATH = "/api/v1/internal/products/batch";

const productIdSchema = z.string().regex(/^[a-f0-9]{24}$/);

const productSnapshotSchema = z.object({
  productId: productIdSchema,
  title: z.string().min(1),
  slug: z.string().min(1),
  priceAmountMinor: z.number().int().nonnegative(),
  priceCurrency: z.string().regex(/^[A-Z]{3}$/),
  firstImage: z.string().nullable(),
  shopId: productIdSchema,
  sellerId: z.uuid(),
  categoryId: productIdSchema,
  status: z.string().min(1),
  ratingAvg: z.number().nonnegative(),
  ratingCount: z.number().int().nonnegative(),
  version: z.number().int().nonnegative(),
  shopStatus: z.string().min(1),
  shopAccountHidden: z.boolean(),
});

export type CatalogProductSnapshot = z.infer<typeof productSnapshotSchema>;

const batchResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(productSnapshotSchema),
    missingIds: z.array(productIdSchema),
  }),
});

export interface CatalogBatchResult {
  items: CatalogProductSnapshot[];
  missingIds: string[];
}

class RetryableCatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableCatalogError";
  }
}

class CatalogResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogResponseError";
  }
}

const breaker = new CircuitBreaker({
  failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
  resetTimeoutMs: CIRCUIT_RESET_TIMEOUT_MS,
  shouldTrip: (error) => error instanceof RetryableCatalogError,
});

export function resetCatalogCircuitBreaker(): void {
  breaker.reset();
}

async function fetchSnapshotsOnce(
  uniqueIds: string[],
): Promise<CatalogBatchResult> {
  const body = JSON.stringify({ productIds: uniqueIds });
  const timestamp = String(Date.now());
  const signature = hmacSha256Hex(
    `POST:${PATH}:${timestamp}:${body}`,
    config.internal_service_secret,
  );
  const url = `${config.catalog_service_url.replace(/\/+$/, "")}${PATH}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-signature": signature,
        "x-internal-timestamp": timestamp,
      },
      body,
      signal: controller.signal,
    });
  } catch (error) {
    throw new RetryableCatalogError(
      error instanceof Error ? error.message : "Catalog request failed",
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    if (response.status >= 500 || response.status === 429) {
      throw new RetryableCatalogError(
        `Catalog service returned ${response.status}`,
      );
    }
    throw new CatalogResponseError(
      `Catalog service returned ${response.status}`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new CatalogResponseError("Catalog service returned invalid JSON");
  }

  const parsed = batchResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new CatalogResponseError(
      "Catalog service returned an invalid product snapshot payload",
    );
  }

  const requested = new Set(uniqueIds);
  const seenItems = new Set<string>();
  const seenMissing = new Set<string>();

  for (const item of parsed.data.data.items) {
    if (!requested.has(item.productId) || seenItems.has(item.productId)) {
      throw new CatalogResponseError(
        "Catalog service returned an unexpected or duplicate product id",
      );
    }
    seenItems.add(item.productId);
  }
  for (const id of parsed.data.data.missingIds) {
    if (!requested.has(id) || seenMissing.has(id) || seenItems.has(id)) {
      throw new CatalogResponseError(
        "Catalog service returned an inconsistent missingIds list",
      );
    }
    seenMissing.add(id);
  }
  if (seenItems.size + seenMissing.size !== requested.size) {
    throw new CatalogResponseError(
      "Catalog service omitted requested product ids",
    );
  }

  return {
    items: parsed.data.data.items,
    missingIds: parsed.data.data.missingIds,
  };
}

async function getProductSnapshots(
  productIds: string[],
): Promise<CatalogBatchResult> {
  const uniqueIds = [...new Set(productIds)];
  if (uniqueIds.length === 0) {
    return { items: [], missingIds: [] };
  }
  if (uniqueIds.length > MAX_BATCH_SIZE) {
    throw new BadRequestError(
      `At most ${MAX_BATCH_SIZE} products can be resolved in one batch`,
      "productIds",
    );
  }
  for (const id of uniqueIds) {
    if (!productIdSchema.safeParse(id).success) {
      throw new BadRequestError("Invalid product id", "productIds");
    }
  }

  try {
    return await breaker.execute(() =>
      retryWithBackoff(() => fetchSnapshotsOnce(uniqueIds), {
        maxAttempts: MAX_ATTEMPTS,
        baseDelayMs: BASE_RETRY_DELAY_MS,
        shouldRetry: (error) => error instanceof RetryableCatalogError,
      }),
    );
  } catch (error) {
    logger.error("Catalog product snapshot lookup failed — failing closed", {
      error: error instanceof Error ? error.message : String(error),
    });
    throw new ServiceUnavailableError(
      "Unable to load products from catalog-service",
      "CATALOG_UNAVAILABLE",
    );
  }
}

export const CatalogClient = {
  getProductSnapshots,
};
