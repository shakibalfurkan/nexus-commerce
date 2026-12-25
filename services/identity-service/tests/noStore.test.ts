import { describe, it, expect, vi } from "vitest";

vi.mock("../src/config/index.js", () => ({
  default: {
    node_env: "test",
    customer_client_url: "http://localhost:3000",
    seller_client_url: "http://localhost:5173",
    admin_client_url: "http://localhost:5174",
  },
}));

import { deliverSessionTokens } from "../src/utils/sendSessionResponse.js";
import { requireClientSurface } from "../src/utils/clientSurface.js";

describe("token response delivery", () => {
  it("marks token-bearing responses as no-store", () => {
    const res = { setHeader: vi.fn(), cookie: vi.fn() };

    deliverSessionTokens(
      res as never,
      { accessToken: "access", refreshToken: "refresh" },
      "customer-web",
    );

    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });

  it("returns tokens in the body only for the customer storefront", () => {
    const res = { setHeader: vi.fn(), cookie: vi.fn() };
    const tokens = { accessToken: "access", refreshToken: "refresh" };

    expect(deliverSessionTokens(res as never, tokens, "customer-web")).toBe(
      tokens,
    );
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it("sets httpOnly cookies for seller/admin surfaces", () => {
    for (const surface of ["seller-web", "admin-web"]) {
      const res = { setHeader: vi.fn(), cookie: vi.fn() };
      const result = deliverSessionTokens(
        res as never,
        { accessToken: "access", refreshToken: "refresh" },
        surface,
      );

      expect(result).toEqual({});
      const prefix = surface === "seller-web" ? "seller" : "admin";
      expect(res.cookie).toHaveBeenCalledWith(
        `${prefix}_access`,
        "access",
        expect.objectContaining({ httpOnly: true }),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        `${prefix}_refresh`,
        "refresh",
        expect.objectContaining({ httpOnly: true }),
      );
    }
  });

  it("rejects a missing or unknown X-Client-Type instead of guessing a surface", () => {
    for (const clientType of [undefined, "", "unknown-web"]) {
      expect(() => requireClientSurface(clientType)).toThrowError(
        expect.objectContaining({
          statusCode: 400,
          field: "CLIENT_TYPE_MISMATCH",
        }),
      );
    }
  });
});
