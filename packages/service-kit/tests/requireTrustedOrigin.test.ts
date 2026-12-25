import { describe, expect, it } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "@nexus/errors";
import { createRequireTrustedOrigin } from "../src/requireTrustedOrigin.js";

const middleware = createRequireTrustedOrigin({
  trustedOrigins: ["https://app.nexus.test/", null, undefined],
});

function run(req: Record<string, unknown>): (err?: unknown) => unknown {
  let captured: unknown;
  const next: NextFunction = (err?: unknown) => {
    captured = err;
  };
  middleware(req as unknown as Request, {} as Response, next);
  return () => captured;
}

describe("createRequireTrustedOrigin", () => {
  it("allows safe methods even with an auth cookie", () => {
    expect(
      run({
        method: "GET",
        headers: { origin: "https://evil.test" },
        cookies: { seller_access: "token" },
      })(),
    ).toBeUndefined();
  });

  it("allows body-token requests without auth cookies", () => {
    expect(
      run({ method: "POST", headers: { origin: "https://evil.test" } })(),
    ).toBeUndefined();
  });

  it("rejects cookie-authenticated unsafe requests from unknown or missing origins", () => {
    expect(() =>
      run({
        method: "PATCH",
        headers: { origin: "https://evil.test" },
        cookies: { seller_refresh: "token" },
      }),
    ).toThrow(ForbiddenError);

    expect(() =>
      run({
        method: "DELETE",
        headers: {},
        cookies: { seller_access: "token" },
      }),
    ).toThrow(ForbiddenError);
  });

  it("allows cookie-authenticated unsafe requests from a configured origin", () => {
    expect(
      run({
        method: "POST",
        headers: { origin: "https://app.nexus.test" },
        cookies: { seller_access: "token" },
      })(),
    ).toBeUndefined();
  });

  it("rejects cookie-authenticated unsafe requests marked cross-site", () => {
    expect(() =>
      run({
        method: "POST",
        headers: {
          origin: "https://app.nexus.test",
          "sec-fetch-site": "cross-site",
        },
        cookies: { seller_refresh: "token" },
      }),
    ).toThrow(ForbiddenError);
  });

  it("allows same-origin and same-site fetch metadata", () => {
    for (const value of ["same-origin", "same-site", "none"]) {
      expect(
        run({
          method: "POST",
          headers: {
            origin: "https://app.nexus.test",
            "sec-fetch-site": value,
          },
          cookies: { seller_refresh: "token" },
        })(),
      ).toBeUndefined();
    }
  });
});
