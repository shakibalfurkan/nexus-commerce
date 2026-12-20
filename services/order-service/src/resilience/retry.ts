export interface RetryOptions {
  /** Total attempts including the first (AGENTS cap: 3). */
  maxAttempts?: number;
  baseDelayMs?: number;
  shouldRetry: (error: unknown) => boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Exponential-backoff retry for outbound HTTP dependencies. Non-retryable
 * errors break immediately; after the final attempt the last error is thrown
 * so the caller maps it to its fail-closed domain error.
 */
export async function retryWithBackoff<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 50;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (!options.shouldRetry(error) || attempt === maxAttempts) break;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }

  throw lastError;
}
