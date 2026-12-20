import type { ZodTypeAny } from "zod";
import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAsync.js";

/**
 * Validates `{body, params, query}` against the route schema and writes parsed
 * body/params back. Express 5 `req.query` is read-only, so parsed query is
 * exposed as `req.validatedQuery` for controllers.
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
      if (query !== undefined) req.validatedQuery = query;
      next();
    },
  );
};

export default validateRequest;
