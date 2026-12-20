import { CircuitBreakerError } from "@nexus/errors";
import logger from "../utils/logger.js";

/**
 * Minimal in-memory circuit breaker for outbound service dependencies,
 * copied from catalog-service. Only retryable dependency failures trip it;
 * an upstream answer (even a 4xx/invalid payload) proves reachability.
 */
export type CircuitBreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerOptions {
  failureThreshold: number;
  resetTimeoutMs: number;
  shouldTrip?: (error: unknown) => boolean;
}

export class CircuitBreaker {
  private state: CircuitBreakerState = "CLOSED";
  private failureCount = 0;
  private lastFailureTime = 0;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly shouldTrip: (error: unknown) => boolean;

  constructor(options: CircuitBreakerOptions) {
    this.failureThreshold = options.failureThreshold;
    this.resetTimeoutMs = options.resetTimeoutMs;
    this.shouldTrip = options.shouldTrip ?? (() => true);
  }

  getState(): CircuitBreakerState {
    return this.state;
  }

  reset(): void {
    this.state = "CLOSED";
    this.failureCount = 0;
    this.lastFailureTime = 0;
  }

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.state === "HALF_OPEN") {
      throw new CircuitBreakerError(
        "Circuit breaker is HALF_OPEN — trial request already in flight",
      );
    }

    if (this.state === "OPEN") {
      const elapsed = Date.now() - this.lastFailureTime;
      if (elapsed >= this.resetTimeoutMs) {
        this.state = "HALF_OPEN";
        logger.warn("Circuit breaker transitioning OPEN → HALF_OPEN");
      } else {
        throw new CircuitBreakerError(
          "Circuit breaker is OPEN — dependency unavailable",
        );
      }
    }

    try {
      const result = await operation();
      this.onSuccess();
      return result;
    } catch (error) {
      if (this.shouldTrip(error)) {
        this.onFailure();
      } else {
        this.onSuccess();
      }
      throw error;
    }
  }

  private onSuccess(): void {
    this.failureCount = 0;
    if (this.state === "HALF_OPEN") {
      this.state = "CLOSED";
      logger.info("Circuit breaker CLOSED — dependency recovered");
    }
  }

  private onFailure(): void {
    this.lastFailureTime = Date.now();

    if (this.state === "HALF_OPEN") {
      this.state = "OPEN";
      logger.warn("Circuit breaker re-opened from HALF_OPEN");
      return;
    }

    this.failureCount++;
    if (this.failureCount >= this.failureThreshold) {
      this.state = "OPEN";
      logger.warn("Circuit breaker OPENED", {
        failureCount: this.failureCount,
        threshold: this.failureThreshold,
      });
    }
  }
}
