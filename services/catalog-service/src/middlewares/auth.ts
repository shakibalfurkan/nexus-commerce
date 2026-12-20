import type { RequestHandler } from "express";
import config from "../config/index.js";
import {
  createAuthMiddleware,
  type IAuthMiddleware,
} from "@nexus/service-kit";

const auth = createAuthMiddleware({
  accessTokenSecret: config.jwt.access_token_secret,
  issuer: config.jwt.issuer,
  audience: config.jwt.audience,
});

/**
 * Verifies identity-service access tokens (cookie or Bearer) and gates on the
 * session's active role. Implementation lives in `@nexus/service-kit`;
 * catalog-service never issues tokens.
 */
export const authenticate: RequestHandler = auth.authenticate;
export const requireRole: IAuthMiddleware["requireRole"] = auth.requireRole;
