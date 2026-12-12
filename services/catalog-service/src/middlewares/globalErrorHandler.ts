import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { Error as MongooseError } from "mongoose";
import type { TErrorResponse, TErrorSource } from "@nexus/shared-types";
import { handleZodError } from "@nexus/shared-types";
import { AppError } from "@nexus/errors";
import logger from "../utils/logger.js";
import config from "../config/index.js";

/**
 * Identity's error handler shape, with Prisma branches replaced by Mongo:
 * Mongoose ValidationError → 400, duplicate key (11000) → 409 with the
 * conflicting field from `keyPattern`, CastError → 400 invalid id.
 */
const globalErrorHandler: ErrorRequestHandler = (err, req, res, _next) => {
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
    errorSources = [{ field: err.field || "application", message: err.message }];
  } else if (err instanceof MongooseError.ValidationError) {
    statusCode = 400;
    message = "Validation failed";
    errorType = "ValidationError";
    isOperational = true;
    errorSources = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
  } else if (
    err !== null &&
    typeof err === "object" &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  ) {
    const keyPattern =
      (err as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
    const field = Object.keys(keyPattern)[0] ?? "unknown";
    statusCode = 409;
    message = "Resource already exists";
    errorType = "DuplicateError";
    isOperational = true;
    errorSources = [{ field, message: `${field} already exists`, code: "11000" }];
  } else if (err instanceof MongooseError.CastError) {
    statusCode = 400;
    message = "Invalid identifier";
    errorType = "ValidationError";
    isOperational = true;
    errorSources = [{ field: err.path || "id", message: "Invalid identifier format" }];
  } else if (err.name === "JsonWebTokenError") {
    statusCode = 401;
    message = "Invalid authentication token";
    errorType = "AuthenticationError";
    isOperational = true;
    errorSources = [{ field: "token", message: "Token is malformed or invalid" }];
  } else if (err.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Authentication token expired";
    errorType = "AuthenticationError";
    isOperational = true;
    errorSources = [{ field: "token", message: "Token has expired, please login again" }];
  } else if (err.name === "MulterError") {
    statusCode = 400;
    message = "File upload failed";
    errorType = "FileUploadError";
    isOperational = true;
    errorSources = [{ field: "file", message: err.message }];
  } else if (err instanceof Error) {
    message = err.message;
    errorSources = [{ field: "server", message: err.message }];
  }

  const errorResponse: TErrorResponse = {
    success: false,
    message,
    errorType,
    errors: errorSources,
    ...(config.node_env === "development" && { stack: err?.stack }),
  };

  const logMetadata = {
    statusCode,
    errorType,
    isOperational,
    method: req.method,
    path: req.path,
    ip: req.ip,
    requestId: req.requestId,
  };

  if (statusCode >= 500) {
    logger.error({ message: `${message} - ${err?.message}`, error: err, stack: err?.stack, ...logMetadata });
  } else if (statusCode >= 400) {
    logger.warn({ message: `${message} - ${err?.message}`, ...logMetadata });
  }

  if (!isOperational) {
    logger.error({
      message: "Non-operational error occurred - this should be investigated",
      error: err,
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
