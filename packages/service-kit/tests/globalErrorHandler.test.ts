import { describe, expect, it, vi } from "vitest";
import { BadRequestError } from "@nexus/errors";
import type { Request, Response } from "express";
import { createGlobalErrorHandler } from "../src/globalErrorHandler.js";
import { mapBodyParserError } from "../src/errorMappers.js";

function invoke(
  handler: ReturnType<typeof createGlobalErrorHandler>,
  error: unknown,
  requestId = "req-1",
) {
  let status = 0;
  let body: Record<string, unknown> = {};
  const res = {
    status: (code: number) => {
      status = code;
      return res;
    },
    json: (payload: Record<string, unknown>) => {
      body = payload;
    },
  } as unknown as Response;
  const req = {
    method: "GET",
    path: "/items",
    requestId,
    ip: "1.2.3.4",
    headers: {},
  } as unknown as Request;
  handler(error, req, res, () => undefined);
  return { status, body };
}

describe("createGlobalErrorHandler", () => {
  it("maps AppError into the standard envelope with request id and timestamp", () => {
    const logger = { error: vi.fn(), warn: vi.fn() };
    const handler = createGlobalErrorHandler({
      nodeEnv: "production",
      logger,
    });
    const { status, body } = invoke(
      handler,
      new BadRequestError("Bad input", "name"),
    );
    expect(status).toBe(400);
    expect(body).toMatchObject({
      success: false,
      message: "Bad input",
      errorType: "BadRequestError",
      errors: [{ field: "name", message: "Bad input" }],
      requestId: "req-1",
    });
    expect(typeof body.timestamp).toBe("string");
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("redacts non-operational errors in production but not development", () => {
    const prodLogger = { error: vi.fn(), warn: vi.fn() };
    const prod = invoke(
      createGlobalErrorHandler({
        nodeEnv: "production",
        logger: prodLogger,
      }),
      new Error("secret database detail"),
    );
    expect(prod.status).toBe(500);
    expect(prod.body.message).toBe("Internal server error");
    expect(prod.body.errors).toEqual([
      { field: "server", message: "An unexpected error occurred" },
    ]);

    const dev = invoke(
      createGlobalErrorHandler({
        nodeEnv: "development",
        logger: { error: vi.fn(), warn: vi.fn() },
      }),
      new Error("secret database detail"),
    );
    expect(dev.body.message).toBe("secret database detail");
  });

  it("uses a service mapper before shared handling and maps body-parser errors", () => {
    const handler = createGlobalErrorHandler({
      nodeEnv: "test",
      logger: { error: vi.fn(), warn: vi.fn() },
      mapError: mapBodyParserError,
    });
    const { status, body } = invoke(
      handler,
      Object.assign(new Error("bad json"), { type: "entity.parse.failed" }),
    );
    expect(status).toBe(400);
    expect(body).toMatchObject({
      message: "Malformed request body",
      errors: [{ field: "body", message: "Request body is not valid JSON" }],
    });
  });
});
