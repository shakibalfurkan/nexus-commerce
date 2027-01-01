import { useState, type ReactNode } from "react";
import { Link, Outlet, useLocation } from "@tanstack/react-router";
import { useAuthSession } from "@nexus/auth-client";
import { DashboardShell } from "@nexus/web-shared/components/DashboardShell";
import { resolveSidebarDefaultOpen } from "@nexus/web-shared/lib/sidebarState";
import { authClient } from "@/features/auth/authClient";
import { useLogout } from "@/features/auth/useLogout";
import {
  brand,
  getBreadcrumbs,
  getNavSections,
  secondarySections,
} from "./navConfig";

export function DashboardLayout({ content }: { content?: ReactNode } = {}) {
  const location = useLocation();
  const user = useAuthSession(authClient, (state) => state.user);
  const logout = useLogout();
  const [defaultOpen] = useState(() =>
    resolveSidebarDefaultOpen(document.cookie, window.innerWidth),
  );

  if (!user) return content ?? <Outlet />;

  return (
    <DashboardShell<"/" | "/invites">
      defaultOpen={defaultOpen}
      brand={brand}
      sections={getNavSections(user.role)}
      secondarySections={secondarySections}
      currentPath={location.pathname}
      breadcrumbs={getBreadcrumbs(location.pathname)}
      user={{
        name: user.name,
        email: user.email,
        roleLabel: user.role.join(", "),
      }}
      isSigningOut={logout.isPending}
      onSignOut={() => logout.mutate()}
      renderLink={(to) => <Link to={to} />}
    >
      {content ?? <Outlet />}
    </DashboardShell>
  );
}
