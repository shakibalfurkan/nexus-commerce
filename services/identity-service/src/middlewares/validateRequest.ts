import type { ZodObject, ZodTypeAny } from "zod";
import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAsync.js";

const validateRequest = (schema: ZodTypeAny) => {
  return catchAsync(
    async (req: Request, _res: Response, next: NextFunction) => {
      await schema.parseAsync({
        body: req.body,
        params: req.params,
        query: req.query,
      });
      next();
    },
  );
};

export default validateRequest;
