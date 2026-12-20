import { describe, it, expect, vi, beforeEach } from "vitest";
import { UserRoles } from "../src/generated/prisma/enums.js";

const { mockConfig, userRepo, provisionAccountMock, hashPasswordMock } =
  vi.hoisted(() => ({
    mockConfig: {
      super_admin_email: "  Boss@Example.COM  ",
      super_admin_password: "SalFurkan21@#",
      super_admin_first_name: "",
      super_admin_last_name: "",
      bcrypt_salt_round: 4,
    } as Record<string, unknown>,
    userRepo: {
      findUserByEmailIncludingDeleted: vi.fn(),
    },
    provisionAccountMock: vi.fn(),
    hashPasswordMock: vi.fn(async () => "hashed-password"),
  }));

vi.mock("../src/config/index.js", () => ({ default: mockConfig }));
vi.mock("../src/lib/prisma.js", () => ({
  prisma: { user: { count: vi.fn() } },
}));
vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.mock("../src/utils/passwordHandler.js", () => ({
  hashPassword: hashPasswordMock,
}));
vi.mock("../src/modules/users/provisionAccount.js", () => ({
  provisionAccount: provisionAccountMock,
}));
vi.mock("../src/repositories/user.js", () => userRepo);

import {
  validateSuperAdminEnv,
  createSuperAdmin,
} from "../src/bootstrap/superAdmin.js";

const validEnv = {
  email: "boss@example.com",
  password: "SalFurkan21@#",
  name: "Super Admin",
};

describe("SUPER_ADMIN env validation", () => {
  beforeEach(() => {
    mockConfig.super_admin_email = "  Boss@Example.COM  ";
    mockConfig.super_admin_password = "SalFurkan21@#";
    mockConfig.super_admin_first_name = "";
    mockConfig.super_admin_last_name = "";
  });

  it("normalizes the email and defaults empty names instead of failing", () => {
    expect(validateSuperAdminEnv()).toEqual({
      email: "boss@example.com",
      password: "SalFurkan21@#",
      name: "Super Admin",
    });
  });

  it("keeps explicitly configured names as one display name", () => {
    mockConfig.super_admin_first_name = " Shakib ";
    mockConfig.super_admin_last_name = "Al Furkan";

    const env = validateSuperAdminEnv();
    expect(env.name).toBe("Shakib Al Furkan");
  });

  it("reports the concrete invalid field", () => {
    mockConfig.super_admin_password = "short";

    expect(() => validateSuperAdminEnv()).toThrow(/password/);
  });
});

describe("createSuperAdmin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userRepo.findUserByEmailIncludingDeleted.mockResolvedValue(null);
    provisionAccountMock.mockResolvedValue(undefined);
  });

  it("creates the account through the atomic provisioning path", async () => {
    await createSuperAdmin(validEnv);

    expect(hashPasswordMock).toHaveBeenCalledWith("SalFurkan21@#", 4);
    expect(provisionAccountMock).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "boss@example.com",
        password: "hashed-password",
        name: "Super Admin",
        role: [UserRoles.SUPER_ADMIN],
        actorId: "system",
        auditAction: "SUPER_ADMIN_BOOTSTRAPPED",
      }),
    );
    const provisionInput = provisionAccountMock.mock.calls[0]?.[0] as {
      termsAcceptedAt?: Date;
      emailVerifiedAt?: Date;
    };
    expect(provisionInput.termsAcceptedAt).toBeInstanceOf(Date);
    expect(provisionInput.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it("is idempotent when the configured email is already SUPER_ADMIN", async () => {
    userRepo.findUserByEmailIncludingDeleted.mockResolvedValue({
      id: "user-1",
      email: "boss@example.com",
      role: [UserRoles.SUPER_ADMIN],
      deletedAt: null,
    });

    await createSuperAdmin(validEnv);
    expect(provisionAccountMock).not.toHaveBeenCalled();
  });

  it("refuses an email that belongs to a customer/seller/admin account", async () => {
    userRepo.findUserByEmailIncludingDeleted.mockResolvedValue({
      id: "user-1",
      email: "boss@example.com",
      role: [UserRoles.CUSTOMER],
      deletedAt: null,
    });

    await expect(createSuperAdmin(validEnv)).rejects.toThrow(
      /existing CUSTOMER credential/,
    );
    expect(provisionAccountMock).not.toHaveBeenCalled();
  });

  it("refuses a SUPER_ADMIN that also holds another role", async () => {
    userRepo.findUserByEmailIncludingDeleted.mockResolvedValue({
      id: "user-1",
      email: "boss@example.com",
      role: [UserRoles.SUPER_ADMIN, UserRoles.CUSTOMER],
      deletedAt: null,
    });

    await expect(createSuperAdmin(validEnv)).rejects.toThrow(
      /SUPER_ADMIN,CUSTOMER/,
    );
  });

  it("explains a soft-deleted account instead of failing on the unique constraint", async () => {
    userRepo.findUserByEmailIncludingDeleted.mockResolvedValue({
      id: "user-1",
      email: "boss@example.com",
      role: [UserRoles.SUPER_ADMIN],
      deletedAt: new Date(),
    });

    await expect(createSuperAdmin(validEnv)).rejects.toThrow(/soft-deleted/);
    expect(provisionAccountMock).not.toHaveBeenCalled();
  });
});
