import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config/index.js", () => ({
  default: {
    node_env: "test",
    customer_client_url: "http://localhost:3000",
    seller_client_url: "http://seller.localhost:5173",
    admin_client_url: "http://admin.localhost:5174",
  },
}));

vi.mock("../src/modules/auth/auth.service.js", () => ({
  AuthService: {
    refreshToken: vi.fn(async () => ({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      role: ["SELLER"],
    })),
    logout: vi.fn(async () => undefined),
  },
}));

import { AuthValidation } from "../src/modules/auth/auth.validation.js";
import { AuthController } from "../src/modules/auth/auth.controller.js";

describe("session route validation", () => {
  it("accepts cookie-only or body-token refresh/logout payloads", async () => {
    for (const schema of [
      AuthValidation.refreshTokenValidationSchema,
      AuthValidation.logoutValidationSchema,
    ]) {
      await expect(schema.parseAsync({ body: undefined })).resolves.toEqual({
        body: {},
      });
      await expect(
        schema.parseAsync({ body: { refreshToken: "token" } }),
      ).resolves.toEqual({ body: { refreshToken: "token" } });
    }
  });

  it("rejects unexpected or empty body fields", async () => {
    for (const schema of [
      AuthValidation.refreshTokenValidationSchema,
      AuthValidation.logoutValidationSchema,
    ]) {
      await expect(
        schema.parseAsync({ body: { accessToken: "unexpected" } }),
      ).rejects.toThrow();
      await expect(
        schema.parseAsync({ body: { refreshToken: "" } }),
      ).rejects.toThrow();
    }
  });
});

describe("route-derived surface", () => {
  it("reads and rotates only the route surface cookie even if a client header conflicts", async () => {
    const { AuthService } = await import(
      "../src/modules/auth/auth.service.js"
    );
    vi.mocked(AuthService.refreshToken).mockClear();
    const res = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
      setHeader: vi.fn(),
      status: vi.fn(),
      json: vi.fn(),
    };
    res.status.mockReturnValue(res);
    const req = {
      clientSurface: "seller-web",
      headers: { "x-client-type": "admin-web" },
      cookies: { admin_refresh: "wrong", seller_refresh: "right" },
      body: {},
    } as never;
    const next = vi.fn();

    AuthController.refreshToken(req, res as never, next);
    await new Promise((resolve) => setImmediate(resolve));

    expect(next).not.toHaveBeenCalled();
    expect(AuthService.refreshToken).toHaveBeenCalledWith(
      "right",
      "seller-web",
    );
    expect(res.cookie).toHaveBeenCalledWith(
      "seller_access",
      "new-access",
      expect.any(Object),
    );
    expect(res.cookie).toHaveBeenCalledWith(
      "seller_refresh",
      "new-refresh",
      expect.any(Object),
    );
    expect(res.cookie).not.toHaveBeenCalledWith(
      "admin_access",
      expect.anything(),
      expect.anything(),
    );
  });
});

describe("logout response", () => {
  it("is no-store and clears only the route surface cookies", async () => {
    for (const [surface, access, refresh] of [
      ["seller-web", "seller_access", "seller_refresh"],
      ["admin-web", "admin_access", "admin_refresh"],
      ["customer-web", "customer_access", "customer_refresh"],
    ] as const) {
      const res = {
        cookie: vi.fn(),
        clearCookie: vi.fn(),
        setHeader: vi.fn(),
        status: vi.fn(),
        json: vi.fn(),
      };
      res.status.mockReturnValue(res);

      const req = {
        clientSurface: surface,
        headers: { "x-client-type": "admin-web" },
        cookies: {},
        body: {},
      } as never;
      const next = vi.fn();
      AuthController.logout(req, res as never, next);
      await new Promise((resolve) => setImmediate(resolve));

      expect(next).not.toHaveBeenCalled();
      expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
      if (surface === "customer-web") {
        // customer-web sets and clears its own server-side cookies.
        expect(res.clearCookie).not.toHaveBeenCalled();
      } else {
        expect(res.clearCookie).toHaveBeenCalledWith(
          access,
          expect.any(Object),
        );
        expect(res.clearCookie).toHaveBeenCalledWith(
          refresh,
          expect.any(Object),
        );
        expect(res.clearCookie).toHaveBeenCalledTimes(2);
      }
    }
  });
});
