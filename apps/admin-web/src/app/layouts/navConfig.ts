import { LayoutDashboard, Store, UserPlus } from "lucide-react";
import { USER_ROLES, type UserRole } from "@nexus/contracts";
import type {
  SidebarNavItem,
  SidebarNavSection,
} from "@nexus/web-shared/components/AppSidebar";
import type {
  DashboardBreadcrumb,
} from "@nexus/web-shared/components/DashboardShell";
import { env } from "../../../env";

export type DashboardPath = "/" | "/invites";

export const brand = {
  name: "Nexus Admin",
  shortName: "A",
};

export function getNavSections(
  roles: readonly UserRole[],
): SidebarNavSection<DashboardPath>[] {
  const items: SidebarNavItem<DashboardPath>[] = [
    { label: "Overview", icon: LayoutDashboard, to: "/" },
  ];
  if (roles.includes(USER_ROLES.SUPER_ADMIN)) {
    items.push({ label: "Invites", icon: UserPlus, to: "/invites" });
  }
  return [{ items }];
}

export const secondarySections: SidebarNavSection<DashboardPath>[] = [
  {
    items: [
      {
        label: "Storefront",
        icon: Store,
        href: env.VITE_CUSTOMER_APP_URL.replace(/\/+$/, ""),
      },
    ],
  },
];

function humanizeSegment(segment: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    decoded = segment;
  }
  return decoded
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

const knownPaths = new Map<string, DashboardPath>([
  ["/", "/"],
  ["/invites", "/invites"],
]);

/** Breadcrumbs are shell chrome only for nested routes (2+ segments). */
export function getBreadcrumbs(
  pathname: string,
): DashboardBreadcrumb<DashboardPath>[] {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) return [];

  let prefix = "";
  return segments.map((segment) => {
    prefix += `/${segment}`;
    return {
      label: humanizeSegment(segment),
      to: knownPaths.get(prefix),
    };
  });
}
