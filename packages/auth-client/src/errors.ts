import axios from "axios";
import {
  parseErrorEnvelope,
  type NormalizedApiError,
} from "@nexus/contracts";

export class AuthApiError extends Error implements NormalizedApiError {
  readonly status: number;
  readonly code?: string;
  readonly errorType?: string;
  readonly fieldErrors: Record<string, string>;
  readonly requestId?: string;

  constructor(error: NormalizedApiError) {
    super(error.message);
    this.name = "AuthApiError";
    this.status = error.status;
    this.code = error.code;
    this.errorType = error.errorType;
    this.fieldErrors = error.fieldErrors;
    this.requestId = error.requestId;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isAuthApiError(value: unknown): value is AuthApiError {
  return value instanceof AuthApiError;
}

export function normalizeAxiosError(error: unknown): AuthApiError {
  if (error instanceof AuthApiError) return error;

  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (typeof status === "number") {
      return new AuthApiError(parseErrorEnvelope(status, error.response?.data));
    }

    return new AuthApiError({
      status: 0,
      message:
        error.code === "ECONNABORTED"
          ? "The request timed out. Please try again."
          : "Unable to reach the server. Check your connection and try again.",
      code: error.code === "ECONNABORTED" ? "NETWORK_TIMEOUT" : "NETWORK_ERROR",
      fieldErrors: {},
    });
  }

  const message =
    error instanceof Error && error.message
      ? error.message
      : "Something went wrong. Please try again.";

  return new AuthApiError({
    status: 0,
    message,
    code: "UNKNOWN_ERROR",
    fieldErrors: {},
  });
}
