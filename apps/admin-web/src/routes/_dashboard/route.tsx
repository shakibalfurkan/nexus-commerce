import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ADMIN_ROLES } from "@nexus/contracts";
import { RoleGuard } from "@/app/RoleGuard";
import { PageLoader } from "@nexus/web-shared/components/PageLoader";
import { AdminDenied } from "@/features/auth/components/AdminDenied";
import { createRoleGuardBeforeLoad } from "@/features/auth/guards";

export const Route = createFileRoute("/_dashboard")({
  pendingComponent: PageLoader,
  beforeLoad: createRoleGuardBeforeLoad(ADMIN_ROLES),
  component: DashboardRoute,
});

function DashboardRoute() {
  return (
    <RoleGuard
      allowedRoles={ADMIN_ROLES}
      renderDenied={() => <AdminDenied />}
    >
      <Outlet />
    </RoleGuard>
  );
}
