import { describe, expect, it } from "vitest";
import { retryWithBackoff } from "../src/retry.js";

describe("retryWithBackoff", () => {
  it("retries retryable errors and returns the successful result", async () => {
    let attempts = 0;
    const result = await retryWithBackoff(
      async (attempt) => {
        attempts = attempt;
        if (attempt < 3) throw new Error("retryable");
        return "ok";
      },
      { maxAttempts: 3, baseDelayMs: 1, shouldRetry: () => true },
    );
    expect(result).toBe("ok");
    expect(attempts).toBe(3);
  });

  it("stops immediately on non-retryable errors", async () => {
    const operation = async () => {
      throw new Error("fatal");
    };
    let calls = 0;
    await expect(
      retryWithBackoff(
        async (attempt) => {
          calls = attempt;
          return operation();
        },
        { maxAttempts: 3, baseDelayMs: 1, shouldRetry: () => false },
      ),
    ).rejects.toThrow("fatal");
    expect(calls).toBe(1);
  });

  it("throws the last error after exhausting attempts", async () => {
    let calls = 0;
    await expect(
      retryWithBackoff(
        async (attempt) => {
          calls = attempt;
          throw new Error(`fail-${attempt}`);
        },
        { maxAttempts: 2, baseDelayMs: 1, shouldRetry: () => true },
      ),
    ).rejects.toThrow("fail-2");
    expect(calls).toBe(2);
  });
});
