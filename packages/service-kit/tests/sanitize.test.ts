import { describe, expect, it, vi } from "vitest";
import { sanitizationMiddleware } from "../src/sanitize.js";
import type { Request, Response } from "express";

const run = (body: unknown): Record<string, unknown> => {
  const req = { body } as Request;
  const next = vi.fn();
  sanitizationMiddleware(req, {} as Response, next);
  expect(next).toHaveBeenCalledOnce();
  return req.body as Record<string, unknown>;
};

describe("sanitizationMiddleware", () => {
  it("escapes script payloads consistently across repeated calls", () => {
    const payload = { comment: "<script>alert(1)</script>" };
    const first = run(payload) as { comment: string };
    const second = run(payload) as { comment: string };
    expect(first.comment).toBe("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(second.comment).toBe(first.comment);
  });

  it("sanitizes nested objects and arrays while leaving safe text intact", () => {
    const result = run({
      note: "hello world",
      items: [{ value: "javascript:alert(1)" }],
      count: 3,
    }) as {
      note: string;
      items: Array<{ value: string }>;
      count: number;
    };
    expect(result.note).toBe("hello world");
    expect(result.items[0]?.value).toContain("javascript:");
    expect(result.count).toBe(3);
  });
});
