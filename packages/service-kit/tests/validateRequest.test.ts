import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { NextFunction, Request, Response } from "express";
import validateRequest from "../src/validateRequest.js";

function runValidator(
  handler: (req: Request, res: Response, next: NextFunction) => void,
  req: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const next: NextFunction = (err?: unknown) => {
      if (err) reject(err);
      else resolve(req);
    };
    handler(req as unknown as Request, {} as Response, next);
  });
}

describe("validateRequest", () => {
  const schema = z.object({
    body: z.object({ name: z.string().trim() }),
    params: z.object({ id: z.string() }),
    query: z.object({ page: z.coerce.number() }),
  });

  it("writes parsed body and params back and stashes parsed query", async () => {
    const req: Record<string, unknown> = {
      body: { name: "  Ada  " },
      params: { id: "123" },
      query: { page: "2" },
    };

    await runValidator(validateRequest(schema), req);

    expect(req.body).toEqual({ name: "Ada" });
    expect(req.params).toEqual({ id: "123" });
    expect(req.validatedQuery).toEqual({ page: 2 });
  });

  it("forwards validation failures to next", async () => {
    const req: Record<string, unknown> = {
      body: { name: 42 },
      params: { id: "123" },
      query: { page: "2" },
    };

    await expect(runValidator(validateRequest(schema), req)).rejects.toThrow();
  });
});
