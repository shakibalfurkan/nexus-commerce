import {
  CircuitBreaker as SharedCircuitBreaker,
  type CircuitBreakerOptions as SharedCircuitBreakerOptions,
  type CircuitBreakerState,
} from "@nexus/service-kit";
import config from "../config/index.js";
import logger from "../utils/logger.js";

export type { CircuitBreakerState };

export interface CircuitBreakerOptions
  extends Omit<SharedCircuitBreakerOptions, "logger"> {
  /** Optional predicate: which errors count as dependency failures. */
  shouldTrip?: (error: unknown) => boolean;
}

export class CircuitBreaker extends SharedCircuitBreaker {
  constructor(options: CircuitBreakerOptions) {
    super({ ...options, logger });
  }
}

/**
 * Create a `CircuitBreaker` from the service config. If `shouldTrip` is
 * omitted, all errors trip the breaker.
 */
export function createCircuitBreaker(
  shouldTrip?: (error: unknown) => boolean,
): CircuitBreaker {
  return new CircuitBreaker({
    failureThreshold: config.resilience.circuitBreakerFailureThreshold,
    resetTimeoutMs: config.resilience.circuitBreakerResetTimeoutMs,
    ...(shouldTrip !== undefined ? { shouldTrip } : {}),
  });
}
