import type { NextFunction, Request, RequestHandler, Response } from "express";
import { UnauthorizedError } from "@nexus/errors";
import { hmacSha256Hex, safeEqualHex } from "./crypto.js";

const DEFAULT_WINDOW_MS = 5 * 60 * 1000;

export interface IVerifyInternalCallOptions {
  secret: string;
  /** Absolute validity window around `x-internal-timestamp`; defaults to 5 minutes. */
  windowMs?: number;
}

/**
 * HMAC guard for service-to-service calls. The signature covers
 * method + path + timestamp + body and the timestamp window is absolute, so
 * future-dated timestamps are rejected too.
 */
export function createVerifyInternalCall(
  options: IVerifyInternalCallOptions,
): RequestHandler {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;

  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const signature = req.headers["x-internal-signature"];
    const timestamp = req.headers["x-internal-timestamp"];

    if (!signature || !timestamp) {
      throw new UnauthorizedError("Missing internal service credentials");
    }

    const requestTime = parseInt(timestamp as string);
    const now = Date.now();

    if (
      Number.isNaN(requestTime) ||
      Math.abs(now - requestTime) > windowMs
    ) {
      throw new UnauthorizedError("Request timestamp expired");
    }

    const path = `${req.baseUrl}${req.path}`;
    const payload = `${req.method.toUpperCase()}:${path}:${timestamp}:${JSON.stringify(req.body ?? {})}`;
    const expectedSignature = hmacSha256Hex(payload, options.secret);

    if (!safeEqualHex(String(signature), expectedSignature)) {
      throw new UnauthorizedError("Invalid internal service signature");
    }

    next();
  };
}
