import { describe, expect, it } from "vitest";
import { USER_ROLES } from "@nexus/contracts";
import { resolveSidebarDefaultOpen } from "@nexus/web-shared/lib/sidebarState";
import { getBreadcrumbs, getNavSections } from "../src/app/layouts/navConfig";

describe("sidebar state resolution", () => {
  it("starts collapsed below 1024px without a cookie and honors the cookie", () => {
    expect(resolveSidebarDefaultOpen("", 1023)).toBe(false);
    expect(resolveSidebarDefaultOpen("", 1024)).toBe(true);
    expect(resolveSidebarDefaultOpen("sidebar_state=false", 1440)).toBe(false);
    expect(resolveSidebarDefaultOpen("sidebar_state=true", 768)).toBe(true);
  });
});

describe("admin navigation", () => {
  it("shows Invites only to super admins", () => {
    const adminItems = getNavSections([USER_ROLES.ADMIN])[0]?.items ?? [];
    const superAdminItems = getNavSections([USER_ROLES.SUPER_ADMIN])[0]?.items ?? [];

    expect(adminItems.map((item) => item.label)).toEqual(["Overview"]);
    expect(superAdminItems.map((item) => item.label)).toEqual([
      "Overview",
      "Invites",
    ]);
  });

  it("only renders breadcrumbs for nested routes", () => {
    expect(getBreadcrumbs("/")).toEqual([]);
    expect(getBreadcrumbs("/invites")).toEqual([]);
    expect(getBreadcrumbs("/users/42")).toEqual([
      { label: "Users", to: undefined },
      { label: "42", to: undefined },
    ]);
  });
});
