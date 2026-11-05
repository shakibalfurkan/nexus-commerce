import { describe, it, expect } from "vitest";

describe("requireRole and ownership", () => {
  it("denies non-admin on /users/:id", async () => {
    const { requireRole } = await import("../src/middlewares/auth.js");
    const next = vi.fn();
    const req: any = { user: { id: "u1", role: "CUSTOMER" } };
    const res: any = {};
    const mw = requireRole("ADMIN" as any);
    expect(() => mw(req, res, next)).toThrow();
  });
});

import { vi } from "vitest";
