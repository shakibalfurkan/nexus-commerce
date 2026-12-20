import type { ErrorRequestHandler } from "express";
import config from "../config/index.js";
import logger from "../utils/logger.js";
import { Prisma } from "../generated/prisma/client.js";
import {
  createGlobalErrorHandler,
  mapJsonWebTokenError,
  mapMulterError,
  mapPrismaKnownRequestError,
  type TSimplifiedError,
} from "@nexus/service-kit";

function mapIdentityError(err: unknown): TSimplifiedError | null {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return mapPrismaKnownRequestError({
      code: err.code,
      meta: err.meta as unknown as Record<string, unknown> | undefined,
    });
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    return {
      statusCode: 400,
      message: "Invalid query parameters",
      errorType: "ValidationError",
      isOperational: true,
      errorSources: [
        {
          field: "query",
          message: "Invalid data provided to database query",
        },
      ],
    };
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    return {
      statusCode: 503,
      message: "Database initialization failed",
      errorType: "DatabaseError",
      isOperational: false,
      errorSources: [
        {
          field: "database",
          message: "Failed to initialize database connection",
          code: err.errorCode ?? "unknown",
        },
      ],
    };
  }

  if (
    err instanceof Error &&
    (err.name === "RedisError" || err.message.includes("Redis"))
  ) {
    return {
      statusCode: 503,
      message: "Cache service unavailable",
      errorType: "CacheError",
      isOperational: true,
      errorSources: [
        {
          field: "cache",
          message: "Redis operation failed - operating in degraded mode",
        },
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
    mapError: mapIdentityError,
  });

export default globalErrorHandler;
