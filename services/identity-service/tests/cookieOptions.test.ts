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

    setCookie(res as never, "refreshToken", "value");
    clearCookie(res as never, "refreshToken");

    const setOptions = res.cookie.mock.calls[0]?.[2] as Record<string, unknown>;
    const { maxAge: _maxAge, ...expected } = setOptions;

    expect(res.clearCookie).toHaveBeenCalledWith("refreshToken", expected);
  });
});
