import { describe, expect, it, vi, beforeEach } from "vitest";

const { authService, writeAuditLog } = vi.hoisted(() => ({
  authService: {
    assertClientSurface: vi.fn(),
    verifyCredentials: vi.fn(),
    completeLogin: vi.fn(),
  },
  writeAuditLog: vi.fn(),
}));

vi.mock("../src/modules/auth/auth.service.js", () => ({
  AuthService: authService,
}));
vi.mock("../src/lib/prisma.js", () => ({ prisma: {} }));
vi.mock("../src/repositories/auditLog.js", () => ({ writeAuditLog }));

import { SellerService } from "../src/modules/seller/seller.service.js";
import { AdminService } from "../src/modules/admin/admin.service.js";

const context = {
  clientType: "seller-web",
  ipAddress: "203.0.113.9",
  userAgent: "test",
};

describe("login surface role gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authService.completeLogin.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER", "SELLER"],
      accessToken: "access",
      refreshToken: "refresh",
    });
  });

  it("rejects a seller login without SELLER and issues no session", async () => {
    authService.verifyCredentials.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER"],
    });

    await expect(
      SellerService.sellerLogin(
        { email: "user@example.com", password: "Password1!" },
        context,
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      field: "NO_SELLER_ROLE",
    });

    expect(authService.completeLogin).not.toHaveBeenCalled();
  });

  it("issues a seller session with activeRole SELLER for dual-role accounts", async () => {
    authService.verifyCredentials.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER", "SELLER"],
    });

    await SellerService.sellerLogin(
      { email: "user@example.com", password: "Password1!" },
      context,
    );

    expect(authService.completeLogin).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "SELLER",
      "seller-web",
    );
  });

  it("denies admin login for a customer account and audits it", async () => {
    authService.verifyCredentials.mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      role: ["CUSTOMER"],
    });

    await expect(
      AdminService.adminLogin(
        { email: "user@example.com", password: "Password1!" },
        { ...context, clientType: "admin-web" },
      ),
    ).rejects.toMatchObject({ statusCode: 403, message: "Access denied" });

    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "ADMIN_LOGIN_DENIED_NO_ROLE" }),
    );
    expect(authService.completeLogin).not.toHaveBeenCalled();
  });

  it("keeps SUPER_ADMIN as the active role for super admin login", async () => {
    authService.verifyCredentials.mockResolvedValue({
      id: "u1",
      email: "admin@example.com",
      role: ["SUPER_ADMIN"],
    });

    await AdminService.adminLogin(
      { email: "admin@example.com", password: "Password1!" },
      { ...context, clientType: "admin-web" },
    );

    expect(authService.completeLogin).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "SUPER_ADMIN",
      "admin-web",
    );
  });
});
