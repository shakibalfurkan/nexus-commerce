import type { NextFunction, Request, Response } from "express";
import { NotFoundError } from "@nexus/errors";

const notFoundHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  const error = new NotFoundError(
    `Route ${req.method} ${req.originalUrl} not found`,
  );
  next(error);
};

export default notFoundHandler;
