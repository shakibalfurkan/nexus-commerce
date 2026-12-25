import { describe, it, expect, vi } from "vitest";

vi.mock("../src/config/index.js", () => ({
  default: { node_env: "production" },
}));

import { setCookie, clearCookie } from "../src/utils/cookieHandler.js";

describe("cookie clearing", () => {
  it("sends the same attributes as setCookie", () => {
    const res = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    };

    setCookie(res as never, "seller_refresh", "value");
    clearCookie(res as never, "seller_refresh");

    const setOptions = res.cookie.mock.calls[0]?.[2] as Record<string, unknown>;
    const { maxAge: _maxAge, ...expected } = setOptions;

    expect(res.clearCookie).toHaveBeenCalledWith("seller_refresh", expected);
  });

  it("uses Lax, HttpOnly, Secure cookies in production", () => {
    const res = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    };

    setCookie(res as never, "seller_refresh", "value");

    expect(res.cookie).toHaveBeenCalledWith(
      "seller_refresh",
      "value",
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
      }),
    );
  });
});
