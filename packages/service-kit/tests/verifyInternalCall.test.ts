import { describe, expect, it } from "vitest";
import { createVerifyInternalCall } from "../src/verifyInternalCall.js";
import { hmacSha256Hex } from "../src/crypto.js";
import type { NextFunction, Request, Response } from "express";

const secret = "test-internal-secret";

function fakeReq(overrides: Record<string, unknown> = {}): Request {
  return {
    method: "GET",
    baseUrl: "/internal",
    path: "/users/1/status",
    headers: {},
    body: {},
    ...overrides,
  } as unknown as Request;
}

function signatureFor(req: Request, timestamp: string): string {
  const path = `${req.baseUrl}${req.path}`;
  return hmacSha256Hex(
    `${req.method.toUpperCase()}:${path}:${timestamp}:${JSON.stringify(req.body ?? {})}`,
    secret,
  );
}

describe("createVerifyInternalCall", () => {
  const middleware = createVerifyInternalCall({ secret });

  it("calls next for a valid signature and fresh timestamp", async () => {
    const req = fakeReq();
    const timestamp = String(Date.now());
    req.headers["x-internal-timestamp"] = timestamp;
    req.headers["x-internal-signature"] = signatureFor(req, timestamp);
    let called = false;
    const next: NextFunction = () => {
      called = true;
    };
    await middleware(req, {} as Response, next);
    expect(called).toBe(true);
  });

  it("rejects missing headers", async () => {
    await expect(
      middleware(fakeReq(), {} as Response, () => {}),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("rejects stale and future timestamps", async () => {
    for (const shift of [-6 * 60 * 1000, 6 * 60 * 1000]) {
      const req = fakeReq();
      const timestamp = String(Date.now() + shift);
      req.headers["x-internal-timestamp"] = timestamp;
      req.headers["x-internal-signature"] = signatureFor(req, timestamp);
      await expect(
        middleware(req, {} as Response, () => {}),
      ).rejects.toMatchObject({ statusCode: 401 });
    }
  });

  it("rejects a tampered body", async () => {
    const req = fakeReq();
    const timestamp = String(Date.now());
    const signature = signatureFor(req, timestamp);
    req.body = { changed: true };
    req.headers["x-internal-timestamp"] = timestamp;
    req.headers["x-internal-signature"] = signature;
    await expect(
      middleware(req, {} as Response, () => {}),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});
