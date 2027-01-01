import { describe, expect, it } from "vitest";
import {
  isNavItemActive,
  readSidebarCookie,
  resolveSidebarDefaultOpen,
} from "@nexus/web-shared/lib/sidebarState";
import { getBreadcrumbs } from "../src/app/layouts/navConfig";

describe("sidebar state resolution", () => {
  it("expands without a cookie on desktop and collapses below 1024px", () => {
    expect(resolveSidebarDefaultOpen("", 1440)).toBe(true);
    expect(resolveSidebarDefaultOpen("", 1024)).toBe(true);
    expect(resolveSidebarDefaultOpen("", 1023)).toBe(false);
    expect(resolveSidebarDefaultOpen("", 768)).toBe(false);
  });

  it("lets the sidebar_state cookie win over viewport width", () => {
    expect(resolveSidebarDefaultOpen("theme=dark; sidebar_state=false", 1440)).toBe(false);
    expect(resolveSidebarDefaultOpen("sidebar_state=true; other=1", 320)).toBe(true);
  });

  it("ignores unrelated and malformed cookies", () => {
    expect(readSidebarCookie("sidebar_state=maybe")).toBeUndefined();
    expect(readSidebarCookie("sidebar_state_extra=true")).toBeUndefined();
    expect(resolveSidebarDefaultOpen("sidebar_state=yes", 1024)).toBe(true);
  });
});

describe("nav matching and breadcrumbs", () => {
  it("matches the root exactly and nested paths by prefix", () => {
    expect(isNavItemActive("/", "/")).toBe(true);
    expect(isNavItemActive("/products", "/")).toBe(false);
    expect(isNavItemActive("/invites", "/invites")).toBe(true);
    expect(isNavItemActive("/invites/123", "/invites")).toBe(true);
  });

  it("only renders breadcrumbs for nested routes", () => {
    expect(getBreadcrumbs("/")).toEqual([]);
    expect(getBreadcrumbs("/shop")).toEqual([]);
    expect(getBreadcrumbs("/products/42")).toEqual([
      { label: "Products", to: undefined },
      { label: "42", to: undefined },
    ]);
    expect(getBreadcrumbs("/shop/settings")).toHaveLength(2);
  });
});
