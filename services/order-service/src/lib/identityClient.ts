import { z } from "zod";
import { ServiceUnavailableError } from "@nexus/errors";
import config from "../config/index.js";
import { hmacSha256Hex } from "../utils/crypto.js";
import logger from "../utils/logger.js";
import { CircuitBreaker } from "../resilience/circuitBreaker.js";
import { retryWithBackoff } from "../resilience/retry.js";

/**
 * Signed client for identity-service's internal account-status endpoint.
 *
 * Used before checkout for fresh verification/suspension/deletion state and
 * the default shipping-address snapshot. Fails closed (503) on any timeout,
 * transport error, upstream 5xx, or malformed payload. A 404 means the
 * account does not exist and is reported as `null` so checkout can reject it.
 */

const REQUEST_TIMEOUT_MS = 3000;
const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 50;
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_RESET_TIMEOUT_MS = 30_000;

const addressSnapshotSchema = z.object({
  id: z.uuid(),
  label: z.string().nullable(),
  recipientName: z.string().min(1),
  phone: z.string().min(1),
  street: z.string().min(1),
  apartment: z.string().nullable(),
  city: z.string().min(1),
  state: z.string().nullable(),
  postalCode: z.string().min(1),
  country: z.string().regex(/^[A-Z]{2}$/),
  isDefault: z.boolean(),
});

const accountStatusResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    userId: z.uuid(),
    emailVerifiedAt: z.iso.datetime().nullable(),
    suspendedAt: z.iso.datetime().nullable(),
    deletedAt: z.iso.datetime().nullable(),
    shippingAddress: addressSnapshotSchema.nullable(),
  }),
});

export type IdentityAccountStatus = z.infer<
  typeof accountStatusResponseSchema
>["data"];

class RetryableIdentityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableIdentityError";
  }
}

class IdentityResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityResponseError";
  }
}

class IdentityNotFoundError extends Error {
  constructor() {
    super("Identity account not found");
    this.name = "IdentityNotFoundError";
  }
}

const breaker = new CircuitBreaker({
  failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
  resetTimeoutMs: CIRCUIT_RESET_TIMEOUT_MS,
  shouldTrip: (error) => error instanceof RetryableIdentityError,
});

export function resetIdentityCircuitBreaker(): void {
  breaker.reset();
}

function signStatusRequest(path: string, timestamp: string): string {
  return hmacSha256Hex(
    `GET:${path}:${timestamp}:{}`,
    config.internal_service_secret,
  );
}

async function fetchAccountStatusOnce(
  userId: string,
): Promise<IdentityAccountStatus | null> {
  const path = `/api/v1/internal/users/${encodeURIComponent(userId)}/status`;
  const url = `${config.identity_service_url.replace(/\/+$/, "")}${path}`;
  const timestamp = String(Date.now());
  const signature = signStatusRequest(path, timestamp);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        "x-internal-signature": signature,
        "x-internal-timestamp": timestamp,
      },
      signal: controller.signal,
    });
  } catch (error) {
    throw new RetryableIdentityError(
      error instanceof Error ? error.message : "Identity request failed",
    );
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    if (response.status >= 500 || response.status === 429) {
      throw new RetryableIdentityError(
        `Identity service returned ${response.status}`,
      );
    }
    throw new IdentityResponseError(
      `Identity service returned ${response.status}`,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new IdentityResponseError("Identity service returned invalid JSON");
  }

  const parsed = accountStatusResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new IdentityResponseError(
      "Identity service returned an invalid account-status payload",
    );
  }
  if (parsed.data.data.userId !== userId) {
    throw new IdentityResponseError(
      "Identity service returned status for a different account",
    );
  }
  return parsed.data.data;
}

async function getAccountStatus(
  userId: string,
): Promise<IdentityAccountStatus | null> {
  try {
    return await breaker.execute(() =>
      retryWithBackoff(() => fetchAccountStatusOnce(userId), {
        maxAttempts: MAX_ATTEMPTS,
        baseDelayMs: BASE_RETRY_DELAY_MS,
        shouldRetry: (error) => error instanceof RetryableIdentityError,
      }),
    );
  } catch (error) {
    if (error instanceof IdentityNotFoundError) {
      return null;
    }
    logger.error("Identity account-status lookup failed — failing closed", {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new ServiceUnavailableError(
      "Unable to verify account status with identity-service",
      "IDENTITY_UNAVAILABLE",
    );
  }
}

export const IdentityClient = {
  getAccountStatus,
};
