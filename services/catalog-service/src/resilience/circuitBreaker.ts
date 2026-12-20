import {
  CircuitBreaker as SharedCircuitBreaker,
  type CircuitBreakerOptions as SharedCircuitBreakerOptions,
  type CircuitBreakerState,
} from "@nexus/service-kit";
import logger from "../utils/logger.js";

export type { CircuitBreakerState };
export type CircuitBreakerOptions = Omit<SharedCircuitBreakerOptions, "logger">;

/**
 * Catalog wrapper around the shared circuit breaker, injecting this service's
 * logger. Behaviour (thresholds, shouldTrip, half-open recovery) lives in
 * `@nexus/service-kit`.
 */
export class CircuitBreaker extends SharedCircuitBreaker {
  constructor(options: CircuitBreakerOptions) {
    super({ ...options, logger });
  }
}
