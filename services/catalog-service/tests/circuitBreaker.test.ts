import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CircuitBreakerError } from "@nexus/errors";

vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { CircuitBreaker } from "../src/resilience/circuitBreaker.js";

class DependencyError extends Error {
  constructor(message = "dependency failed") {
    super(message);
    this.name = "DependencyError";
  }
}

describe("CircuitBreaker", () => {
  let now: number;
  let nowSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    now = 1_000_000;
    nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
  });

  afterEach(() => {
    nowSpy.mockRestore();
    vi.clearAllMocks();
  });

  const breaker = (overrides: Partial<ConstructorParameters<typeof CircuitBreaker>[0]> = {}) =>
    new CircuitBreaker({
      failureThreshold: 3,
      resetTimeoutMs: 1_000,
      shouldTrip: (error) => error instanceof DependencyError,
      ...overrides,
    });

  it("opens after consecutive tripping failures and fast-fails without running the operation", async () => {
    const cb = breaker();
    const operation = vi.fn(async () => {
      throw new DependencyError();
    });

    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(operation)).rejects.toBeInstanceOf(
        DependencyError,
      );
    }
    expect(cb.getState()).toBe("OPEN");

    const blockedOperation = vi.fn(async () => "never");
    await expect(cb.execute(blockedOperation)).rejects.toBeInstanceOf(
      CircuitBreakerError,
    );
    expect(blockedOperation).not.toHaveBeenCalled();
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("resets the failure counter after a success and on non-tripping errors", async () => {
    const cb = breaker();
    const fail = () => {
      throw new DependencyError();
    };

    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    expect(cb.getState()).toBe("CLOSED");

    await expect(cb.execute(async () => "ok")).resolves.toBe("ok");
    // Two more failures are still below the threshold because success reset it.
    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    expect(cb.getState()).toBe("CLOSED");

    // A non-tripping error means the dependency answered; it resets the count.
    const answered = new Error("bad request answered by dependency");
    await expect(cb.execute(async () => Promise.reject(answered))).rejects.toBe(
      answered,
    );
    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    expect(cb.getState()).toBe("CLOSED");

    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    expect(cb.getState()).toBe("OPEN");
  });

  it("allows one HALF_OPEN trial after resetTimeoutMs; success closes the circuit", async () => {
    const cb = breaker();
    const fail = () => {
      throw new DependencyError();
    };
    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    }

    now += 1_000;
    let release!: (value: string) => void;
    const slowTrial = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const trial = cb.execute(slowTrial);
    expect(cb.getState()).toBe("HALF_OPEN");

    // Concurrent caller while trial is in flight is rejected fast.
    await expect(cb.execute(fail)).rejects.toBeInstanceOf(CircuitBreakerError);
    expect(slowTrial).toHaveBeenCalledTimes(1);

    release("recovered");
    await expect(trial).resolves.toBe("recovered");
    expect(cb.getState()).toBe("CLOSED");
    await expect(cb.execute(async () => "ok")).resolves.toBe("ok");
  });

  it("re-opens the circuit when the HALF_OPEN trial fails", async () => {
    const cb = breaker();
    const fail = () => {
      throw new DependencyError();
    };
    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    }

    now += 1_000;
    await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    expect(cb.getState()).toBe("OPEN");

    await expect(cb.execute(async () => "ok")).rejects.toBeInstanceOf(
      CircuitBreakerError,
    );
  });

  it("reset returns the breaker to a clean CLOSED state", async () => {
    const cb = breaker();
    const fail = () => {
      throw new DependencyError();
    };
    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(fail)).rejects.toBeInstanceOf(DependencyError);
    }
    expect(cb.getState()).toBe("OPEN");

    cb.reset();

    expect(cb.getState()).toBe("CLOSED");
    await expect(cb.execute(async () => "ok")).resolves.toBe("ok");
  });
});
