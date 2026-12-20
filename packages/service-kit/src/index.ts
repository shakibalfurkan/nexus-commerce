export { default as catchAsync } from "./catchAsync.js";
export { default as sendResponse } from "./sendResponse.js";
export { default as validateRequest } from "./validateRequest.js";
export {
  createNotFoundHandler,
  default as notFoundHandler,
  type INotFoundLogger,
} from "./notFound.js";
export { requestIdMiddleware } from "./requestId.js";
export { sanitizationMiddleware } from "./sanitize.js";
export {
  createRequireTrustedOrigin,
  type IRequireTrustedOriginOptions,
} from "./requireTrustedOrigin.js";
export {
  createRateLimiter,
  type ICreateRateLimiterOptions,
  type IRateLimiterLogger,
  type IRateLimiterOptions,
  type IRateLimiterRedis,
} from "./rateLimiter.js";
export {
  CircuitBreaker,
  type CircuitBreakerOptions,
  type CircuitBreakerState,
  type ICircuitBreakerLogger,
} from "./circuitBreaker.js";
export { retryWithBackoff, type RetryOptions } from "./retry.js";
export {
  createGlobalErrorHandler,
  type IErrorHandlerLogger,
  type IGlobalErrorHandlerOptions,
} from "./globalErrorHandler.js";
export {
  mapBodyParserError,
  mapJsonWebTokenError,
  mapMulterError,
  mapPrismaKnownRequestError,
} from "./errorMappers.js";

export type { TSimplifiedError } from "@nexus/shared-types";

export { hashSha256Hex, hmacSha256Hex, safeEqualHex } from "./crypto.js";
export {
  createVerifyInternalCall,
  type IVerifyInternalCallOptions,
} from "./verifyInternalCall.js";

export type { UserRole, TTokenType, ITokenPayload, IDecodedToken } from "./tokenTypes.js";
export { verifyToken, type IVerifyTokenOptions } from "./verifyToken.js";
export {
  createAuthMiddleware,
  type IAuthMiddleware,
  type IAuthMiddlewareOptions,
} from "./authMiddleware.js";
