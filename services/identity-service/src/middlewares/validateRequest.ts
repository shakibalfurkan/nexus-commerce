import type { ZodTypeAny } from "zod";
import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAsync.js";

/**
 * Validates `{body, params, query}` against the route schema and writes the
 * parsed body/params back so Zod trims, lowercasing and defaults reach the
 * controllers/services. (Express 5 `req.query` is read-only.)
 */
const validateRequest = (schema: ZodTypeAny) => {
  return catchAsync(
    async (req: Request, _res: Response, next: NextFunction) => {
      const parsed = await schema.parseAsync({
        body: req.body,
        params: req.params,
        query: req.query,
      });
      const { body, params } = parsed as {
        body?: unknown;
        params?: Record<string, string>;
      };
      if (body !== undefined) req.body = body;
      if (params !== undefined) req.params = params;
      next();
    },
  );
};

export default validateRequest;
