import type { RequestHandler } from "express";
import {
  createAuthMiddleware,
  type IAuthMiddleware,
} from "@nexus/service-kit";
import config from "../config/index.js";

const auth = createAuthMiddleware({
  accessTokenSecret: config.jwt.access_token_secret,
  issuer: config.jwt.issuer,
  audience: config.jwt.audience,
});

/**
 * Verifies identity-service access tokens (cookie or Bearer). Order-service
 * never issues tokens; the session's active role is the role gate.
 */
export const authenticate: RequestHandler = auth.authenticate;
export const requireRole: IAuthMiddleware["requireRole"] = auth.requireRole;
