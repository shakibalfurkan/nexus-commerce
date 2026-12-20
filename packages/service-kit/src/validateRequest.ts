import type { NextFunction, Request, Response } from "express";
import type { ZodTypeAny } from "zod";
import catchAsync from "./catchAsync.js";

type TRequestWithValidatedQuery = Request & {
  validatedQuery?: Record<string, unknown>;
};

/**
 * Validates `{body, params, query}` against the route schema and writes the
 * parsed values back so Zod trims, lowercasing and defaults reach the
 * controllers/services. Express 5 `req.query` is read-only, so parsed query
 * values are stashed on `req.validatedQuery`.
 */
const validateRequest = (schema: ZodTypeAny) => {
  return catchAsync(
    async (req: Request, _res: Response, next: NextFunction) => {
      const parsed = await schema.parseAsync({
        body: req.body,
        params: req.params,
        query: req.query,
      });
      const { body, params, query } = parsed as {
        body?: unknown;
        params?: Record<string, string>;
        query?: Record<string, unknown>;
      };
      if (body !== undefined) req.body = body;
      if (params !== undefined) req.params = params;
      if (query !== undefined) {
        (req as TRequestWithValidatedQuery).validatedQuery = query;
      }
      next();
    },
  );
};

export default validateRequest;
