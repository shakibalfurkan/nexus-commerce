import { LayoutDashboard, Store } from "lucide-react";
import type {
  SidebarNavSection,
} from "@nexus/web-shared/components/AppSidebar";
import type {
  DashboardBreadcrumb,
} from "@nexus/web-shared/components/DashboardShell";
import { env } from "../../../env";

export type DashboardPath = "/";

export const brand = {
  name: "Nexus Seller",
  shortName: "S",
};

export const navSections: SidebarNavSection<DashboardPath>[] = [
  {
    items: [{ label: "Overview", icon: LayoutDashboard, to: "/" }],
  },
];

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

const knownPaths = new Map<string, DashboardPath>(
  navSections.flatMap((section) =>
    section.items
      .filter((item): item is Extract<typeof item, { to: DashboardPath }> =>
        "to" in item,
      )
      .map((item) => [item.to, item.to]),
  ),
);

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
