import type { ErrorRequestHandler } from "express";
import { Error as MongooseError } from "mongoose";
import config from "../config/index.js";
import logger from "../utils/logger.js";
import {
  createGlobalErrorHandler,
  mapJsonWebTokenError,
  mapMulterError,
  type TSimplifiedError,
} from "@nexus/service-kit";

function mapCatalogError(err: unknown): TSimplifiedError | null {
  if (err instanceof MongooseError.ValidationError) {
    return {
      statusCode: 400,
      message: "Validation failed",
      errorType: "ValidationError",
      isOperational: true,
      errorSources: Object.values(err.errors).map((e) => ({
        field: e.path,
        message: e.message,
      })),
    };
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  ) {
    const keyPattern =
      (err as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
    const field = Object.keys(keyPattern)[0] ?? "unknown";
    return {
      statusCode: 409,
      message: "Resource already exists",
      errorType: "DuplicateError",
      isOperational: true,
      errorSources: [
        { field, message: `${field} already exists`, code: "11000" },
      ],
    };
  }

  if (err instanceof MongooseError.CastError) {
    return {
      statusCode: 400,
      message: "Invalid identifier",
      errorType: "ValidationError",
      isOperational: true,
      errorSources: [
        { field: err.path || "id", message: "Invalid identifier format" },
      ],
    };
  }

  return mapJsonWebTokenError(err) ?? mapMulterError(err);
}

const globalErrorHandler: ErrorRequestHandler =
  createGlobalErrorHandler({
    nodeEnv: config.node_env,
    logger,
    logClientIp: true,
    mapError: mapCatalogError,
  });

export default globalErrorHandler;
