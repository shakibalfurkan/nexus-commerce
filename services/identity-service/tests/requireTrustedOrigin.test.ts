import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/config/index.js", () => ({
  default: {
    allowed_origins: ["https://ops.nexus.test"],
    customer_client_url: "http://localhost:3000",
    seller_client_url: "http://localhost:5173",
    admin_client_url: "http://localhost:5174",
  },
}));

import { requireTrustedOrigin } from "../src/middlewares/requireTrustedOrigin.js";

type CookieBag = Record<string, string>;

const call = (
  method: string,
  origin: string | undefined,
  cookies: CookieBag = {},
) => {
  const req = { method, headers: { origin }, cookies } as any;
  const next = vi.fn();
  const run = () => requireTrustedOrigin(req, {} as any, next);
  return { run, next };
};

describe("requireTrustedOrigin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows state-changing requests that carry no auth cookie", () => {
    const { run, next } = call("POST", "https://evil.test");
    expect(run).not.toThrow();
    expect(next).toHaveBeenCalled();
  });

  it("allows safe methods even when a cookie is present", () => {
    const { run, next } = call("GET", "https://evil.test", {
      seller_access: "a",
    });
    expect(run).not.toThrow();
    expect(next).toHaveBeenCalled();
  });

  it.each([
    "customer_access",
    "customer_refresh",
    "seller_access",
    "seller_refresh",
    "admin_access",
    "admin_refresh",
  ])("allows a %s cookie from a configured client origin", (cookie) => {
    const { run, next } = call("POST", "http://localhost:5173", {
      [cookie]: "token",
    });
    expect(run).not.toThrow();
    expect(next).toHaveBeenCalled();
  });

  it("allows an explicitly allowlisted origin", () => {
    const { run, next } = call("DELETE", "https://ops.nexus.test", {
      seller_access: "a",
    });
    expect(run).not.toThrow();
    expect(next).toHaveBeenCalled();
  });

  it("normalizes a trailing slash on the origin", () => {
    const { run, next } = call("POST", "http://localhost:5174/", {
      admin_refresh: "r",
    });
    expect(run).not.toThrow();
    expect(next).toHaveBeenCalled();
  });

  it("rejects a cookie-authenticated request from an unknown origin", () => {
    const { run } = call("POST", "https://evil.test", { admin_access: "a" });
    expect(run).toThrow(/origin is not allowed/);
  });

  it("rejects a cookie-authenticated request with no Origin header", () => {
    const { run } = call("POST", undefined, { customer_refresh: "r" });
    expect(run).toThrow(/origin is not allowed/);
  });

  it("rejects a cookie-authenticated request marked cross-site", () => {
    const req = {
      method: "POST",
      headers: {
        origin: "http://localhost:5173",
        "sec-fetch-site": "cross-site",
      },
      cookies: { seller_refresh: "r" },
    } as any;
    const next = vi.fn();
    expect(() => requireTrustedOrigin(req, {} as any, next)).toThrow(
      /origin is not allowed/,
    );
    expect(next).not.toHaveBeenCalled();
  });
});
