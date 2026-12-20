import { CircuitBreakerError } from "@nexus/errors";

export type CircuitBreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface ICircuitBreakerLogger {
  info: (message: string, meta?: Record<string, unknown>) => unknown;
  warn: (message: string, meta?: Record<string, unknown>) => unknown;
}

export interface CircuitBreakerOptions {
  failureThreshold: number;
  resetTimeoutMs: number;
  /** Only errors matching this predicate count as dependency failures. */
  shouldTrip?: (error: unknown) => boolean;
  logger?: ICircuitBreakerLogger;
}

const NOOP_LOGGER: ICircuitBreakerLogger = {
  info: () => undefined,
  warn: () => undefined,
};

/**
 * Minimal in-memory circuit breaker for outbound service dependencies.
 *
 * States:
 *  CLOSED    normal operation; consecutive dependency failures count toward
 *            `failureThreshold`
 *  OPEN      fast-fail with `CircuitBreakerError` until `resetTimeoutMs` passes
 *  HALF_OPEN one trial request is allowed; success closes, failure re-opens
 *
 * A non-tripping error proves the dependency is reachable, so it resets the
 * consecutive failure count.
 */
export class CircuitBreaker {
  private state: CircuitBreakerState = "CLOSED";
  private failureCount = 0;
  private lastFailureTime = 0;
  private halfOpenInFlight = false;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly shouldTrip: (error: unknown) => boolean;
  private readonly logger: ICircuitBreakerLogger;

  constructor(options: CircuitBreakerOptions) {
    this.failureThreshold = options.failureThreshold;
    this.resetTimeoutMs = options.resetTimeoutMs;
    this.shouldTrip = options.shouldTrip ?? (() => true);
    this.logger = options.logger ?? NOOP_LOGGER;
  }

  getState(): CircuitBreakerState {
    return this.state;
  }

  /** Return the breaker to CLOSED with no failure history. */
  reset(): void {
    this.state = "CLOSED";
    this.failureCount = 0;
    this.lastFailureTime = 0;
    this.halfOpenInFlight = false;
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
        if (this.halfOpenInFlight) {
          throw new CircuitBreakerError(
            "Circuit breaker is OPEN — trial request already in flight",
          );
        }
        this.state = "HALF_OPEN";
        this.halfOpenInFlight = true;
        this.logger.warn("Circuit breaker transitioning OPEN → HALF_OPEN");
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
    this.halfOpenInFlight = false;
    if (this.state === "HALF_OPEN") {
      this.state = "CLOSED";
      this.logger.info("Circuit breaker CLOSED — dependency recovered");
    }
  }

  private onFailure(): void {
    this.lastFailureTime = Date.now();

    if (this.state === "HALF_OPEN") {
      this.state = "OPEN";
      this.halfOpenInFlight = false;
      this.logger.warn("Circuit breaker re-opened from HALF_OPEN");
      return;
    }

    this.failureCount += 1;
    if (this.failureCount >= this.failureThreshold) {
      this.state = "OPEN";
      this.logger.warn("Circuit breaker OPENED", {
        failureCount: this.failureCount,
        threshold: this.failureThreshold,
      });
    }
  }
}
