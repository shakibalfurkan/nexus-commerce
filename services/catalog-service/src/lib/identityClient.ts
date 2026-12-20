import { z } from "zod";
import { ServiceUnavailableError } from "@nexus/errors";
import config from "../config/index.js";
import { hmacSha256Hex } from "../utils/crypto.js";
import logger from "../utils/logger.js";
import { CircuitBreaker } from "../resilience/circuitBreaker.js";

/**
 * Signed client for identity-service's internal account-status endpoint.
 *
 * Used before shop creation and (later) checkout: the account state is always
 * fresh, never trusted from JWT claims. Fail closed — any timeout, transport
 * error, upstream failure, or malformed response blocks the caller with 503
 * instead of assuming the account is fine.
 *
 * Retryable dependency failures (network/timeout/5xx/429) are retried up to
 * three attempts with exponential backoff and counted by an in-memory circuit
 * breaker; once open, calls fast-fail as `IDENTITY_UNAVAILABLE` without
 * touching the network.
 */

const REQUEST_TIMEOUT_MS = 3000;
const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 50;
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_RESET_TIMEOUT_MS = 30_000;

const addressSnapshotSchema = z.object({
  id: z.uuid(),
  label: z.string().nullable(),
  recipientName: z.string(),
  phone: z.string(),
  street: z.string(),
  apartment: z.string().nullable(),
  city: z.string(),
  state: z.string().nullable(),
  postalCode: z.string(),
  country: z.string(),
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

class NonRetryableIdentityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableIdentityError";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function signStatusRequest(path: string, timestamp: string): string {
  return hmacSha256Hex(
    `GET:${path}:${timestamp}:{}`,
    config.internal_service_secret,
  );
}

async function fetchAccountStatusOnce(
  userId: string,
): Promise<IdentityAccountStatus> {
  const baseUrl = config.identity_service_url;
  if (!baseUrl) {
    throw new NonRetryableIdentityError(
      "IDENTITY_SERVICE_URL is not configured",
    );
  }

  const path = `/api/v1/internal/users/${encodeURIComponent(userId)}/status`;
  const url = `${baseUrl.replace(/\/+$/, "")}${path}`;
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

  if (!response.ok) {
    if (response.status >= 500 || response.status === 429) {
      throw new RetryableIdentityError(
        `Identity service returned ${response.status}`,
      );
    }
    throw new NonRetryableIdentityError(
      `Identity service returned ${response.status}`,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new NonRetryableIdentityError(
      "Identity service returned invalid JSON",
    );
  }

  const parsed = accountStatusResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new NonRetryableIdentityError(
      "Identity service returned an invalid account-status payload",
    );
  }
  if (parsed.data.data.userId !== userId) {
    throw new NonRetryableIdentityError(
      "Identity service returned status for a different account",
    );
  }
  return parsed.data.data;
}

async function fetchAccountStatusWithRetries(
  userId: string,
): Promise<IdentityAccountStatus> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await fetchAccountStatusOnce(userId);
    } catch (error) {
      lastError = error;
      const retryable = error instanceof RetryableIdentityError;
      if (!retryable || attempt === MAX_ATTEMPTS) break;
      await sleep(BASE_RETRY_DELAY_MS * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

const identityCircuitBreaker = new CircuitBreaker({
  failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
  resetTimeoutMs: CIRCUIT_RESET_TIMEOUT_MS,
  shouldTrip: (error) => error instanceof RetryableIdentityError,
});

export function resetIdentityCircuitBreaker(): void {
  identityCircuitBreaker.reset();
}

async function getAccountStatus(
  userId: string,
): Promise<IdentityAccountStatus> {
  try {
    return await identityCircuitBreaker.execute(() =>
      fetchAccountStatusWithRetries(userId),
    );
  } catch (error) {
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
