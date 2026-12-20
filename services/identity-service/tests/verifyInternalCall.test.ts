import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/config/index.js", () => ({
  default: { internal_service_secret: "internal-secret" },
}));

import verifyInternalCall from "../src/middlewares/verifyInternalCall.js";
import { hmacSha256Hex } from "../src/utils/crypto.js";

const signatureFor = (
  method: string,
  path: string,
  timestamp: string,
  body: unknown = {},
): string =>
  hmacSha256Hex(
    `${method}:${path}:${timestamp}:${JSON.stringify(body ?? {})}`,
    "internal-secret",
  );

function makeReq(
  overrides: {
    method?: string;
    baseUrl?: string;
    path?: string;
    body?: unknown;
    signature?: string | undefined;
    timestamp?: string | undefined;
  } = {},
) {
  return {
    method: overrides.method ?? "GET",
    baseUrl: overrides.baseUrl ?? "/api/v1/internal",
    path: overrides.path ?? "/users/11111111-1111-4111-8111-111111111111/status",
    body: overrides.body,
    headers: {
      "x-internal-signature": overrides.signature,
      "x-internal-timestamp": overrides.timestamp,
    },
  };
}

describe("verifyInternalCall", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("accepts a correctly signed current request and calls next", async () => {
    const timestamp = String(Date.now());
    const path = "/users/u1/status";
    const req = makeReq({
      path,
      timestamp,
      signature: signatureFor("GET", `/api/v1/internal${path}`, timestamp),
    });
    const next = vi.fn();

    await verifyInternalCall(req as never, {} as never, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it("signs the full mounted path, method, timestamp and JSON body", async () => {
    const timestamp = String(Date.now());
    const body = { note: "lookup" };
    const req = makeReq({
      method: "POST",
      baseUrl: "/api/v1/internal",
      path: "/users/u1/actions",
      body,
      timestamp,
      signature: signatureFor(
        "POST",
        "/api/v1/internal/users/u1/actions",
        timestamp,
        body,
      ),
    });
    const next = vi.fn();

    await verifyInternalCall(req as never, {} as never, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("rejects missing headers with 401", async () => {
    await expect(
      verifyInternalCall(makeReq() as never, {} as never, vi.fn()),
    ).rejects.toMatchObject({
      statusCode: 401,
      message: "Missing internal service credentials",
    });
  });

  it("rejects tampered path, method, body and signature", async () => {
    const timestamp = String(Date.now());
    const validSignature = signatureFor(
      "GET",
      "/api/v1/internal/users/u1/status",
      timestamp,
    );

    const tamperedPath = makeReq({
      path: "/users/u2/status",
      timestamp,
      signature: validSignature,
    });
    await expect(
      verifyInternalCall(tamperedPath as never, {} as never, vi.fn()),
    ).rejects.toMatchObject({ statusCode: 401 });

    const tamperedMethod = makeReq({
      method: "POST",
      path: "/users/u1/status",
      timestamp,
      signature: validSignature,
    });
    await expect(
      verifyInternalCall(tamperedMethod as never, {} as never, vi.fn()),
    ).rejects.toMatchObject({ statusCode: 401 });

    const tamperedBody = makeReq({
      body: { extra: true },
      path: "/users/u1/status",
      timestamp,
      signature: validSignature,
    });
    await expect(
      verifyInternalCall(tamperedBody as never, {} as never, vi.fn()),
    ).rejects.toMatchObject({ statusCode: 401 });

    const badSignature = makeReq({
      path: "/users/u1/status",
      timestamp,
      signature: "0".repeat(64),
    });
    await expect(
      verifyInternalCall(badSignature as never, {} as never, vi.fn()),
    ).rejects.toMatchObject({
      statusCode: 401,
      message: "Invalid internal service signature",
    });
  });

  it("rejects expired, future and non-numeric timestamps outside the 5 minute window", async () => {
    const path = "/users/u1/status";

    for (const timestamp of [
      String(Date.now() - 6 * 60 * 1000),
      String(Date.now() + 6 * 60 * 1000),
      "not-a-timestamp",
    ]) {
      const req = makeReq({
        path,
        timestamp,
        signature: signatureFor("GET", `/api/v1/internal${path}`, timestamp),
      });
      await expect(
        verifyInternalCall(req as never, {} as never, vi.fn()),
      ).rejects.toMatchObject({
        statusCode: 401,
        message: "Request timestamp expired",
      });
    }
  });
});
