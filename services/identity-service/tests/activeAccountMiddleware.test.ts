import { beforeEach, describe, expect, it, vi } from "vitest";

const { userRepo } = vi.hoisted(() => ({
  userRepo: { findUserByIdIncludingDeleted: vi.fn() },
}));

vi.mock("../src/config/index.js", () => ({
  default: {
    jwt: { access_token_secret: "access-secret" },
  },
}));
vi.mock("../src/repositories/user.js", () => userRepo);
vi.mock("../src/utils/token/verifyToken.js", () => ({ default: vi.fn() }));

import { requireActiveAccount } from "../src/middlewares/auth.js";
import { UserRoles } from "../src/generated/prisma/enums.js";

const baseUser = {
  id: "u1",
  email: "fresh@example.com",
  name: "Ada",
  role: [UserRoles.ADMIN],
  suspendedAt: null,
  deletedAt: null,
};

describe("requireActiveAccount middleware", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refreshes the request identity from the fresh account row", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(baseUser);
    const req = {
      user: { id: "u1", email: "stale@example.com", role: UserRoles.ADMIN },
    };
    const next = vi.fn();

    await requireActiveAccount()(req as never, {} as never, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toEqual({
      id: "u1",
      email: "fresh@example.com",
      role: UserRoles.ADMIN,
    });
  });

  it("rejects suspended, deleted and missing accounts", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...baseUser,
      suspendedAt: "2026-12-01T00:00:00.000Z",
    });
    await expect(
      requireActiveAccount()(
        { user: { id: "u1", email: "a@b.c", role: UserRoles.ADMIN } } as never,
        {} as never,
        vi.fn(),
      ),
    ).rejects.toThrow("ACCOUNT_SUSPENDED");

    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...baseUser,
      deletedAt: "2026-12-01T00:00:00.000Z",
    });
    await expect(
      requireActiveAccount()(
        { user: { id: "u1", email: "a@b.c", role: UserRoles.ADMIN } } as never,
        {} as never,
        vi.fn(),
      ),
    ).rejects.toThrow("Invalid account");

    userRepo.findUserByIdIncludingDeleted.mockResolvedValue(null);
    await expect(
      requireActiveAccount()(
        { user: { id: "u1", email: "a@b.c", role: UserRoles.ADMIN } } as never,
        {} as never,
        vi.fn(),
      ),
    ).rejects.toThrow("Invalid account");
  });

  it("rejects a token whose active role is no longer on the account", async () => {
    userRepo.findUserByIdIncludingDeleted.mockResolvedValue({
      ...baseUser,
      role: [UserRoles.CUSTOMER],
    });
    const next = vi.fn();

    await expect(
      requireActiveAccount()(
        { user: { id: "u1", email: "a@b.c", role: UserRoles.ADMIN } } as never,
        {} as never,
        next,
      ),
    ).rejects.toThrow("Invalid account");
    expect(next).not.toHaveBeenCalled();
  });
});
