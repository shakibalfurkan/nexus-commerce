import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { requestIdMiddleware } from "../src/requestId.js";

function run(req: Record<string, unknown>) {
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
  } as unknown as Response;
  requestIdMiddleware(req as unknown as Request, res, () => undefined);
  return headers;
}

describe("requestIdMiddleware", () => {
  it("preserves an incoming request id on the request and response", () => {
    const req: Record<string, unknown> = {
      headers: { "x-request-id": "req-123" },
    };
    const headers = run(req);
    expect(req.requestId).toBe("req-123");
    expect((req.headers as Record<string, string>)["x-request-id"]).toBe(
      "req-123",
    );
    expect(headers["X-Request-ID"]).toBe("req-123");
  });

  it("generates a uuid when no header is supplied", () => {
    const req: Record<string, unknown> = { headers: {} };
    const headers = run(req);
    expect(req.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(headers["X-Request-ID"]).toBe(req.requestId);
    expect(
      (req.headers as Record<string, string>)["x-request-id"],
    ).toBe(req.requestId);
  });
});
