import type { TSimplifiedError, TErrorSource } from "@nexus/shared-types";

/**
 * Maps a Prisma `PrismaClientKnownRequestError` (identified by the caller's
 * service-generated `instanceof` check) into the shared error shape.
 */
export function mapPrismaKnownRequestError(error: {
  code: string;
  meta?: Record<string, unknown> | undefined;
}): TSimplifiedError {
  const { code, meta } = error;

  switch (code) {
    case "P2002": {
      const target = meta?.target;
      const fields = Array.isArray(target)
        ? target.map((field) => String(field))
        : typeof target === "string"
          ? [target]
          : [];
      let errorSources: TErrorSource[] = fields
        .filter(Boolean)
        .map((field) => ({
          field,
          message: `${field} already exists`,
          code,
        }));
      if (errorSources.length === 0) {
        errorSources = [
          {
            field: "unknown",
            message: "Resource already exists",
            code,
          },
        ];
      }
      return {
        statusCode: 409,
        message: "Resource already exists",
        errorType: "DuplicateError",
        isOperational: true,
        errorSources,
      };
    }
    case "P2025":
      return {
        statusCode: 404,
        message: "Resource not found",
        errorType: "NotFoundError",
        isOperational: true,
        errorSources: [
          {
            field: "id",
            message:
              typeof meta?.cause === "string" && meta.cause.length > 0
                ? meta.cause
                : "Record not found",
            code,
          },
        ],
      };
    case "P2003":
      return {
        statusCode: 400,
        message: "Invalid reference",
        errorType: "ForeignKeyError",
        isOperational: true,
        errorSources: [
          {
            field:
              typeof meta?.field_name === "string"
                ? meta.field_name
                : "reference",
            message: "Referenced record does not exist",
            code,
          },
        ],
      };
    case "P2011":
      return {
        statusCode: 400,
        message: "Null constraint violation",
        errorType: "ValidationError",
        isOperational: true,
        errorSources: [
          {
            field:
              typeof meta?.constraint === "string" ? meta.constraint : "unknown",
            message: "Required field is missing",
            code,
          },
        ],
      };
    case "P2006": {
      const column =
        typeof meta?.column_name === "string" ? meta.column_name : "unknown";
      return {
        statusCode: 400,
        message: "Invalid data type",
        errorType: "ValidationError",
        isOperational: true,
        errorSources: [
          {
            field: column,
            message: `Invalid value provided for ${column === "unknown" ? "field" : column}`,
            code,
          },
        ],
      };
    }
    case "P1001":
    case "P1002":
    case "P1008":
      return {
        statusCode: 503,
        message: "Database connection failed",
        errorType: "DatabaseError",
        isOperational: false,
        errorSources: [
          {
            field: "database",
            message: "Unable to connect to database",
            code,
          },
        ],
      };
    case "P2024":
      return {
        statusCode: 408,
        message: "Request timeout",
        errorType: "TimeoutError",
        isOperational: true,
        errorSources: [
          {
            field: "query",
            message: "Database operation timed out",
            code,
          },
        ],
      };
    default:
      return {
        statusCode: 400,
        message: "Database operation failed",
        errorType: "DatabaseError",
        isOperational: true,
        errorSources: [
          {
            field: "database",
            message: "Database constraint rejected the request",
            code,
          },
        ],
      };
  }
}

export function mapJsonWebTokenError(err: unknown): TSimplifiedError | null {
  const name =
    typeof err === "object" && err !== null && "name" in err
      ? (err as { name?: unknown }).name
      : undefined;

  if (name === "JsonWebTokenError") {
    return {
      statusCode: 401,
      message: "Invalid authentication token",
      errorType: "AuthenticationError",
      isOperational: true,
      errorSources: [
        { field: "token", message: "Token is malformed or invalid" },
      ],
    };
  }

  if (name === "TokenExpiredError") {
    return {
      statusCode: 401,
      message: "Authentication token expired",
      errorType: "AuthenticationError",
      isOperational: true,
      errorSources: [
        { field: "token", message: "Token has expired, please login again" },
      ],
    };
  }

  return null;
}

export function mapMulterError(err: unknown): TSimplifiedError | null {
  const name =
    typeof err === "object" && err !== null && "name" in err
      ? (err as { name?: unknown }).name
      : undefined;
  if (name !== "MulterError") return null;

  const message = err instanceof Error ? err.message : "File upload failed";
  return {
    statusCode: 400,
    message: "File upload failed",
    errorType: "FileUploadError",
    isOperational: true,
    errorSources: [{ field: "file", message }],
  };
}

/** Maps body-parser errors (malformed JSON, oversized/unsupported bodies). */
export function mapBodyParserError(err: unknown): TSimplifiedError | null {
  const type =
    typeof err === "object" && err !== null && "type" in err
      ? (err as { type?: unknown }).type
      : undefined;

  if (type === "entity.parse.failed") {
    return {
      statusCode: 400,
      message: "Malformed request body",
      errorType: "ValidationError",
      isOperational: true,
      errorSources: [
        { field: "body", message: "Request body is not valid JSON" },
      ],
    };
  }

  if (type === "entity.too.large") {
    return {
      statusCode: 413,
      message: "Request body is too large",
      errorType: "ValidationError",
      isOperational: true,
      errorSources: [
        { field: "body", message: "Request body exceeds the size limit" },
      ],
    };
  }

  if (type === "charset.unsupported" || type === "encoding.unsupported") {
    return {
      statusCode: 415,
      message: "Unsupported request body encoding",
      errorType: "ValidationError",
      isOperational: true,
      errorSources: [
        {
          field: "body",
          message: "Request body encoding is not supported",
        },
      ],
    };
  }

  return null;
}
