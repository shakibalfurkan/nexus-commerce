import { createFileRoute } from "@tanstack/react-router";
import { ADMIN_ROLES } from "@nexus/contracts";
import { RoleGuard } from "@/app/RoleGuard";
import { DashboardLayout } from "@/app/layouts/DashboardLayout";
import { NotFound } from "@/components/feedback/NotFound";
import { RouteError } from "@/components/feedback/RouteError";
import { PageLoader } from "@nexus/web-shared/components/PageLoader";
import { AdminDenied } from "@/features/auth/components/AdminDenied";
import { createRoleGuardBeforeLoad } from "@/features/auth/guards";

export const Route = createFileRoute("/_dashboard")({
  pendingComponent: PageLoader,
  beforeLoad: createRoleGuardBeforeLoad(ADMIN_ROLES),
  errorComponent: (props) => (
    <DashboardLayout content={<RouteError {...props} />} />
  ),
  notFoundComponent: () => (
    <DashboardLayout content={<NotFound />} />
  ),
  component: DashboardRoute,
});

function DashboardRoute() {
  return (
    <RoleGuard
      allowedRoles={ADMIN_ROLES}
      renderDenied={() => <AdminDenied />}
    >
      <DashboardLayout />
    </RoleGuard>
  );
}
