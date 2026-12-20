import jwt from "jsonwebtoken";
import { BadRequestError, UnauthorizedError } from "@nexus/errors";
import type { IDecodedToken, TTokenType } from "./tokenTypes.js";

export interface IVerifyTokenOptions {
  issuer?: string | undefined;
  audience?: string | undefined;
}

/**
 * Verifies a JWT with HS256 pinned and issuer/audience enforced. Every
 * service that accepts identity-service tokens uses this implementation so
 * an invalid token has the same outcome everywhere (401).
 */
export function verifyToken(
  token: string,
  secret: string,
  expectedType?: TTokenType,
  options: IVerifyTokenOptions = {},
): IDecodedToken {
  if (!token) {
    throw new UnauthorizedError("No token provided");
  }

  if (!secret) {
    throw new BadRequestError("JWT secret is not configured");
  }

  const verifyOptions: jwt.VerifyOptions = { algorithms: ["HS256"] };
  if (options.issuer) verifyOptions.issuer = options.issuer;
  if (options.audience) verifyOptions.audience = options.audience;

  let decoded: IDecodedToken;
  try {
    decoded = jwt.verify(token, secret, verifyOptions) as IDecodedToken;
  } catch (error: unknown) {
    throw new UnauthorizedError(
      error instanceof Error ? error.message : "Invalid token",
    );
  }

  if (expectedType && decoded.tokenType !== expectedType) {
    throw new UnauthorizedError(
      `Invalid token type. Expected ${expectedType} token`,
    );
  }

  return decoded;
}
