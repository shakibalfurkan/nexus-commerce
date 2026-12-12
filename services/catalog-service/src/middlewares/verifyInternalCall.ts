import type { Request, Response, NextFunction } from "express";
import { UnauthorizedError } from "@nexus/errors";
import config from "../config/index.js";
import { hmacSha256Hex, safeEqualHex } from "../utils/crypto.js";

const INTERNAL_SIGNATURE_WINDOW_MS = 5 * 60 * 1000;

/**
 * HMAC guard for service-to-service calls (copied from identity-service),
 * with one fix: the window check is absolute, so future timestamps are
 * rejected too (identity only rejected stale ones).
 */
const verifyInternalCall = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const signature = req.headers["x-internal-signature"];
  const timestamp = req.headers["x-internal-timestamp"];

  if (!signature || !timestamp) {
    throw new UnauthorizedError("Missing internal service credentials");
  }

  const requestTime = parseInt(timestamp as string);
  const now = Date.now();

  if (
    Number.isNaN(requestTime) ||
    Math.abs(now - requestTime) > INTERNAL_SIGNATURE_WINDOW_MS
  ) {
    throw new UnauthorizedError("Request timestamp expired");
  }

  const path = `${req.baseUrl}${req.path}`;
  const payload = `${req.method.toUpperCase()}:${path}:${timestamp}:${JSON.stringify(req.body ?? {})}`;
  const expectedSignature = hmacSha256Hex(
    payload,
    config.internal_service_secret,
  );

  if (!safeEqualHex(String(signature), expectedSignature)) {
    throw new UnauthorizedError("Invalid internal service signature");
  }

  next();
};

export default verifyInternalCall;
