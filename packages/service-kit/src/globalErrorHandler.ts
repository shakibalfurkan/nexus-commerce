import type { ErrorRequestHandler, Request } from "express";
import { ZodError } from "zod";
import { AppError } from "@nexus/errors";
import {
  handleZodError,
  type TErrorResponse,
  type TSimplifiedError,
} from "@nexus/shared-types";

export interface IErrorHandlerLogger {
  error(meta: Record<string, unknown>): unknown;
  warn(meta: Record<string, unknown>): unknown;
}

export interface IGlobalErrorHandlerOptions {
  nodeEnv: string;
  logger: IErrorHandlerLogger;
  /**
   * Service-specific error mapping (Prisma/Mongoose/vendor errors), evaluated
   * before the shared Zod/AppError handling. Return null to fall through.
   */
  mapError?: (err: unknown) => TSimplifiedError | null;
  /** Include client IP in structured error logs. */
  logClientIp?: boolean;
}

function mapCommonError(err: unknown): TSimplifiedError {
  if (err instanceof ZodError) {
    return handleZodError(err);
  }

  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      message: err.message,
      errorType: err.name,
      isOperational: err.isOperational,
      errorSources: [
        { field: err.field || "application", message: err.message },
      ],
    };
  }

  if (err instanceof Error) {
    return {
      statusCode: 500,
      message: err.message,
      errorType: "UnknownError",
      isOperational: false,
      errorSources: [{ field: "server", message: err.message }],
    };
  }

  return {
    statusCode: 500,
    message: "Internal server error",
    errorType: "UnknownError",
    isOperational: false,
    errorSources: [
      { field: "unknown", message: "An unexpected error occurred" },
    ],
  };
}

function requestIp(req: Request): string | undefined {
  const header = req.headers["x-forwarded-for"];
  const raw = Array.isArray(header) ? header[0] : header;
  return raw?.split(",")[0]?.trim() || req.ip;
}

/**
 * Creates the standard Nexus Express error handler: maps the error into the
 * shared envelope, logs with request correlation, and redacts non-operational
 * errors in production. Services supply only adapter-specific mapping via
 * `mapError`.
 */
export function createGlobalErrorHandler(
  options: IGlobalErrorHandlerOptions,
): ErrorRequestHandler {
  const {
    nodeEnv,
    logger,
    mapError,
    logClientIp = false,
  } = options;

  return (err, req, res, _next): void => {
    const mapped = mapError?.(err) ?? mapCommonError(err);
    const { statusCode, errorType, isOperational, errorSources } = mapped;

    const requestId = (req as Request & { requestId?: string }).requestId;
    const errorResponse: TErrorResponse = {
      success: false,
      message: mapped.message,
      errorType,
      errors: errorSources,
      timestamp: new Date().toISOString(),
      ...(requestId !== undefined ? { requestId } : {}),
      ...(nodeEnv === "development" &&
      err instanceof Error &&
      err.stack !== undefined
        ? { stack: err.stack }
        : {}),
    };

    const logMetadata = {
      statusCode,
      errorType,
      isOperational,
      method: req.method,
      path: req.path,
      ...(requestId !== undefined ? { requestId } : {}),
      ...(logClientIp ? { ip: requestIp(req) } : {}),
    };

    const detail = err instanceof Error ? err.message : String(err);
    const logMessage = `${mapped.message} - ${detail}`;

    if (statusCode >= 500) {
      logger.error({
        message: logMessage,
        error: err,
        ...(err instanceof Error ? { stack: err.stack } : {}),
        ...logMetadata,
      });
    } else if (statusCode >= 400) {
      logger.warn({ message: logMessage, ...logMetadata });
    }

    if (!isOperational) {
      logger.error({
        message:
          "Non-operational error occurred - this should be investigated",
        error: err,
        ...logMetadata,
      });
      if (nodeEnv === "production") {
        errorResponse.message = "Internal server error";
        errorResponse.errors = [
          { field: "server", message: "An unexpected error occurred" },
        ];
        delete errorResponse.stack;
      }
    }

    res.status(statusCode).json(errorResponse);
  };
}
