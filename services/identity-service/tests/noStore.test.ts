import { describe, it, expect, vi } from "vitest";

vi.mock("../src/config/index.js", () => ({
  default: { node_env: "test" },
}));

import { deliverSessionTokens } from "../src/utils/sendSessionResponse.js";

describe("token response caching", () => {
  it("marks token-bearing responses as no-store", () => {
    const res = { setHeader: vi.fn(), cookie: vi.fn() };

    deliverSessionTokens(
      res as never,
      { accessToken: "access", refreshToken: "refresh" },
      "customer-web",
    );

    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });
});
