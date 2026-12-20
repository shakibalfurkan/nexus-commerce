import type { ErrorRequestHandler } from "express";
import config from "../config/index.js";
import logger from "../utils/logger.js";
import { Prisma } from "../generated/prisma/client.js";
import {
  createGlobalErrorHandler,
  mapBodyParserError,
  mapPrismaKnownRequestError,
  type TSimplifiedError,
} from "@nexus/service-kit";

function mapOrderError(err: unknown): TSimplifiedError | null {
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

  return mapBodyParserError(err);
}

const globalErrorHandler: ErrorRequestHandler =
  createGlobalErrorHandler({
    nodeEnv: config.node_env,
    logger,
    mapError: mapOrderError,
  });

export default globalErrorHandler;
