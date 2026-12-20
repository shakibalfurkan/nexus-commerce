import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import type { TErrorResponse, TErrorSource } from "@nexus/shared-types";
import { handleZodError } from "@nexus/shared-types";
import { AppError } from "@nexus/errors";
import logger from "../utils/logger.js";
import config from "../config/index.js";
import { Prisma } from "../generated/prisma/client.js";

function isBodyParserError(error: unknown, type: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    (error as { type?: unknown }).type === type
  );
}

const globalErrorHandler: ErrorRequestHandler = (
  err,
  req,
  res,
  _next,
): void => {
  let statusCode = 500;
  let message = "Internal server error";
  let errorSources: TErrorSource[] = [
    { field: "unknown", message: "An unexpected error occurred" },
  ];
  let errorType = "UnknownError";
  let isOperational = false;

  if (err instanceof ZodError) {
    const simplified = handleZodError(err);
    statusCode = simplified.statusCode;
    message = simplified.message;
    errorType = simplified.errorType;
    errorSources = simplified.errorSources;
    isOperational = simplified.isOperational;
  } else if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    errorType = err.name;
    isOperational = err.isOperational;
    errorSources = [
      { field: err.field || "application", message: err.message },
    ];
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    isOperational = true;
    switch (err.code) {
      case "P2002": {
        statusCode = 409;
        message = "Resource already exists";
        errorType = "DuplicateError";
        const target = (err.meta?.target as string[] | string | undefined) ?? [];
        const fields = Array.isArray(target) ? target : [target];
        errorSources = fields.filter(Boolean).map((field) => ({
          field: String(field),
          message: `${String(field)} already exists`,
          code: err.code,
        }));
        if (errorSources.length === 0) {
          errorSources = [
            { field: "unknown", message: "Resource already exists", code: err.code },
          ];
        }
        break;
      }
      case "P2025":
        statusCode = 404;
        message = "Resource not found";
        errorType = "NotFoundError";
        errorSources = [
          {
            field: "id",
            message: (err.meta?.cause as string) || "Record not found",
            code: err.code,
          },
        ];
        break;
      case "P2003":
        statusCode = 400;
        message = "Invalid reference";
        errorType = "ForeignKeyError";
        errorSources = [
          {
            field: (err.meta?.field_name as string) || "reference",
            message: "Referenced record does not exist",
            code: err.code,
          },
        ];
        break;
      case "P1001":
      case "P1002":
      case "P1008":
        statusCode = 503;
        message = "Database connection failed";
        errorType = "DatabaseError";
        isOperational = false;
        errorSources = [
          { field: "database", message: "Unable to connect to database", code: err.code },
        ];
        break;
      case "P2024":
        statusCode = 408;
        message = "Request timeout";
        errorType = "TimeoutError";
        errorSources = [
          { field: "query", message: "Database operation timed out", code: err.code },
        ];
        break;
      default:
        statusCode = 400;
        message = "Database operation failed";
        errorType = "DatabaseError";
        errorSources = [
          { field: "database", message: "Database constraint rejected the request", code: err.code },
        ];
    }
  } else if (err instanceof Prisma.PrismaClientValidationError) {
    statusCode = 400;
    message = "Invalid query parameters";
    errorType = "ValidationError";
    isOperational = true;
    errorSources = [
      { field: "query", message: "Invalid data provided to database query" },
    ];
  } else if (err instanceof Prisma.PrismaClientInitializationError) {
    statusCode = 503;
    message = "Database initialization failed";
    errorType = "DatabaseError";
    isOperational = false;
    errorSources = [
      {
        field: "database",
        message: "Failed to initialize database connection",
        code: err.errorCode ?? "unknown",
      },
    ];
  } else if (isBodyParserError(err, "entity.parse.failed")) {
    statusCode = 400;
    message = "Malformed request body";
    errorType = "ValidationError";
    isOperational = true;
    errorSources = [{ field: "body", message: "Request body is not valid JSON" }];
  } else if (isBodyParserError(err, "entity.too.large")) {
    statusCode = 413;
    message = "Request body is too large";
    errorType = "ValidationError";
    isOperational = true;
    errorSources = [{ field: "body", message: "Request body exceeds the size limit" }];
  } else if (
    isBodyParserError(err, "charset.unsupported") ||
    isBodyParserError(err, "encoding.unsupported")
  ) {
    statusCode = 415;
    message = "Unsupported request body encoding";
    errorType = "ValidationError";
    isOperational = true;
    errorSources = [
      { field: "body", message: "Request body encoding is not supported" },
    ];
  } else if (err instanceof Error) {
    message = err.message;
    errorSources = [{ field: "server", message: err.message }];
  }

  const errorResponse: TErrorResponse = {
    success: false,
    message,
    errorType,
    errors: errorSources,
    requestId: req.requestId,
    ...(config.node_env === "development" && { stack: err?.stack }),
  };

  const logMetadata = {
    statusCode,
    errorType,
    isOperational,
    method: req.method,
    path: req.path,
    requestId: req.requestId,
  };

  if (statusCode >= 500) {
    logger.error({
      message: `${message} - ${err?.message}`,
      error: config.node_env === "development" ? err : undefined,
      ...logMetadata,
    });
  } else if (statusCode >= 400) {
    logger.warn({ message: `${message} - ${err?.message}`, ...logMetadata });
  }

  if (!isOperational) {
    logger.error({
      message: "Non-operational error occurred - this should be investigated",
      error: config.node_env === "development" ? err : undefined,
      ...logMetadata,
    });
    if (config.node_env === "production") {
      errorResponse.message = "Internal server error";
      errorResponse.errors = [
        { field: "server", message: "An unexpected error occurred" },
      ];
      delete errorResponse.stack;
    }
  }

  res.status(statusCode).json(errorResponse);
};

export default globalErrorHandler;
