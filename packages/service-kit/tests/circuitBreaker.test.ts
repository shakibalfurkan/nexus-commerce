import { describe, expect, it, vi } from "vitest";
import { CircuitBreakerError } from "@nexus/errors";
import { CircuitBreaker } from "../src/circuitBreaker.js";

describe("CircuitBreaker", () => {
  it("opens after threshold failures and fast-fails", async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      resetTimeoutMs: 10_000,
    });
    const failing = () => Promise.reject(new Error("down"));

    await expect(breaker.execute(failing)).rejects.toThrow("down");
    expect(breaker.getState()).toBe("CLOSED");
    await expect(breaker.execute(failing)).rejects.toThrow("down");
    expect(breaker.getState()).toBe("OPEN");

    const operation = vi.fn();
    await expect(breaker.execute(operation)).rejects.toBeInstanceOf(
      CircuitBreakerError,
    );
    expect(operation).not.toHaveBeenCalled();
  });

  it("closes after a successful half-open trial", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      resetTimeoutMs: 100,
    });

    await expect(
      breaker.execute(() => Promise.reject(new Error("down"))),
    ).rejects.toThrow();
    expect(breaker.getState()).toBe("OPEN");

    now.mockReturnValue(1_100);
    await expect(breaker.execute(async () => "ok")).resolves.toBe("ok");
    expect(breaker.getState()).toBe("CLOSED");
    now.mockRestore();
  });

  it("resets consecutive failures on non-tripping errors", async () => {
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      resetTimeoutMs: 1_000,
      shouldTrip: (error) => (error as Error).message === "retryable",
    });

    await expect(
      breaker.execute(() => Promise.reject(new Error("retryable"))),
    ).rejects.toThrow();
    await expect(
      breaker.execute(() => Promise.reject(new Error("client"))),
    ).rejects.toThrow();
    await expect(
      breaker.execute(() => Promise.reject(new Error("retryable"))),
    ).rejects.toThrow();
    expect(breaker.getState()).toBe("CLOSED");
  });
});
