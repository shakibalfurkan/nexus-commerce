import jwt from "jsonwebtoken";
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from "@nexus/errors";
import config from "../../config/index.js";
import type { IDecodedToken, TTokenType } from "./tokenTypes.js";

/** Copied from identity-service: HS256 pinned, issuer/audience enforced. */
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
    if (
      error instanceof UnauthorizedError ||
      error instanceof ForbiddenError
    ) {
      throw error;
    }
    throw new UnauthorizedError(
      error instanceof Error ? error.message : "Invalid token",
    );
  }
};

export default verifyToken;
