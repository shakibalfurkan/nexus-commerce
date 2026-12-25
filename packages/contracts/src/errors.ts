export const ERROR_CODES = {
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  NO_SELLER_ROLE: "NO_SELLER_ROLE",
  NO_CUSTOMER_PROFILE: "NO_CUSTOMER_PROFILE",
  ACCOUNT_DELETED: "ACCOUNT_DELETED",
  ACCOUNT_SUSPENDED: "ACCOUNT_SUSPENDED",
  INVITE_EXPIRED: "INVITE_EXPIRED",
  INVITE_INVALID: "INVITE_INVALID",
  INVITE_CONSUMED: "INVITE_CONSUMED",
  CLIENT_TYPE_MISMATCH: "CLIENT_TYPE_MISMATCH",
} as const;

export type KnownErrorCode =
  (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface BackendErrorSource {
  field: string | number;
  message: string;
  code?: string;
}

export interface BackendErrorEnvelope {
  success?: false;
  message?: string;
  errorType?: string;
  errors?: BackendErrorSource[];
  requestId?: string;
}

export interface NormalizedApiError {
  status: number;
  message: string;
  code?: string;
  errorType?: string;
  fieldErrors: Record<string, string>;
  requestId?: string;
}

const CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,}$/;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

function asKnownCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const candidate = value.trim();
  if (!candidate || !CODE_PATTERN.test(candidate)) return undefined;
  if (candidate in ERROR_CODES) return candidate;
  // Backend service codes are uppercase snake strings (for example field-level
  // domain codes); only treat a standalone token as a code, never prose.
  return candidate;
}

export function parseErrorEnvelope(
  status: number,
  body: unknown,
): NormalizedApiError {
  const root = asRecord(body);
  if (!root) {
    return {
      status,
      message:
        status >= 500
          ? "The server is temporarily unavailable. Please try again."
          : "Something went wrong. Please try again.",
      fieldErrors: {},
    };
  }

  const rawErrors = Array.isArray(root.errors) ? root.errors : [];
  const fieldErrors: Record<string, string> = {};
  let code: string | undefined;
  let firstSourceMessage: string | undefined;

  for (const item of rawErrors) {
    const source = asRecord(item);
    if (!source) continue;

    const field = source.field;
    const message =
      typeof source.message === "string" ? source.message.trim() : undefined;
    const rawCode = asKnownCode(source.code);
    const fieldCode = asKnownCode(field);
    const messageCode = asKnownCode(message);

    code ??= rawCode ?? fieldCode ?? messageCode;
    firstSourceMessage ??= message;

    if (
      typeof field === "string" &&
      !fieldCode &&
      field !== "application" &&
      field !== "server" &&
      message
    ) {
      fieldErrors[field] = message;
    }
  }

  const rootMessage =
    typeof root.message === "string" ? root.message.trim() : undefined;
  const messageCode = asKnownCode(rootMessage);

  code ??= messageCode;
  const sourceMessage = rootMessage ?? firstSourceMessage;

  const message =
    sourceMessage && !asKnownCode(sourceMessage)
      ? sourceMessage
      : status === 401
        ? "Your email or password is incorrect."
        : status === 403
          ? "You do not have permission to do that."
          : status === 409
            ? "That request conflicts with the current state. Please retry."
            : status === 429
              ? "Too many attempts. Please wait a moment and try again."
              : status >= 500
                ? "The server is temporarily unavailable. Please try again."
                : code ?? "Something went wrong. Please try again.";

  return {
    status,
    message,
    ...(code ? { code } : {}),
    ...(typeof root.errorType === "string"
      ? { errorType: root.errorType }
      : {}),
    fieldErrors,
    ...(typeof root.requestId === "string"
      ? { requestId: root.requestId }
      : {}),
  };
}

export function createApiError(
  status: number,
  body: unknown,
): NormalizedApiError {
  return parseErrorEnvelope(status, body);
}

export function isErrorCode(
  error: unknown,
  code: string,
): error is { code: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: NormalizedApiError };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(error: NormalizedApiError): Result<never> {
  return { ok: false, error };
}

/**
 * Converts a Zod validation failure into the same shape as a backend error so
 * server actions can return one consistent `Result` type.
 */
export function validationErrorFromZod(
  error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> },
  status = 422,
): NormalizedApiError {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path
      .map((segment) => String(segment))
      .filter((segment) => segment.length > 0)
      .join(".");
    const field = path || "application";
    if (!(field in fieldErrors)) fieldErrors[field] = issue.message;
  }

  const firstIssue = error.issues[0];
  return {
    status,
    message: firstIssue?.message ?? "Please check the highlighted fields.",
    code: "VALIDATION_ERROR",
    errorType: "ValidationError",
    fieldErrors,
  };
}
