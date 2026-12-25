import type { NormalizedApiError, Result } from "@nexus/contracts";

/**
 * Browser-side error type thrown by mutation functions after unwrapping a
 * Server Action `Result`. The server never throws for expected failures, so
 * production redaction cannot hide the real message from the user.
 */
export class ActionError extends Error implements NormalizedApiError {
  readonly status: number;
  readonly code?: string;
  readonly errorType?: string;
  readonly fieldErrors: Record<string, string>;
  readonly requestId?: string;

  constructor(error: NormalizedApiError) {
    super(error.message);
    this.name = "ActionError";
    this.status = error.status;
    this.code = error.code;
    this.errorType = error.errorType;
    this.fieldErrors = error.fieldErrors;
    this.requestId = error.requestId;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isActionError(value: unknown): value is ActionError {
  return value instanceof ActionError;
}

export function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw new ActionError(result.error);
  return result.data;
}
