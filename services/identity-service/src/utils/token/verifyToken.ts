import jwt from "jsonwebtoken";
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from "@nexus/errors";
import config from "../../config/index.js";
import type { IDecodedToken, TTokenType } from "./tokenTypes.js";

const verifyToken = (
  token: string,
  secret: string,
  expectedType?: TTokenType,
): IDecodedToken => {
  if (!token) {
    throw new UnauthorizedError("No token provided");
  }

  if (!secret) {
    throw new BadRequestError("JWT secret is not configured");
  }

  try {
    // Pin the algorithm and enforce the issuer/audience this service signs
    // with, so a token minted for another service is rejected here.
    const options: jwt.VerifyOptions = { algorithms: ["HS256"] };
    if (config.jwt.issuer) options.issuer = config.jwt.issuer;
    if (config.jwt.audience) options.audience = config.jwt.audience;

    const decoded = jwt.verify(token, secret, options) as IDecodedToken;

    if (expectedType && decoded.tokenType !== expectedType) {
      throw new ForbiddenError(
        `Invalid token type. Expected ${expectedType} token`,
      );
    }

    return decoded;
  } catch (error: unknown) {
    throw new UnauthorizedError(
      error instanceof Error ? error.message : "Invalid token",
    );
  }
};

export default verifyToken;
