import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";

type TRequestWithRequestId = Request & { requestId?: string };

export const requestIdMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const header = req.headers["x-request-id"];
  const requestId =
    typeof header === "string" && header.trim().length > 0
      ? header.trim()
      : crypto.randomUUID();

  // Downstream proxies/services read the normalized header as well.
  req.headers["x-request-id"] = requestId;
  (req as TRequestWithRequestId).requestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  next();
};
