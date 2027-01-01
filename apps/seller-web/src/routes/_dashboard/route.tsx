import { createFileRoute } from "@tanstack/react-router";
import { SELLER_ROLES } from "@nexus/contracts";
import { RoleGuard } from "@/app/RoleGuard";
import { DashboardLayout } from "@/app/layouts/DashboardLayout";
import { NotFound } from "@/components/feedback/NotFound";
import { RouteError } from "@/components/feedback/RouteError";
import { PageLoader } from "@nexus/web-shared/components/PageLoader";
import { SellerDenied } from "@/features/auth/components/SellerDenied";
import { createRoleGuardBeforeLoad } from "@/features/auth/guards";

export const Route = createFileRoute("/_dashboard")({
  pendingComponent: PageLoader,
  beforeLoad: createRoleGuardBeforeLoad(SELLER_ROLES),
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
      allowedRoles={SELLER_ROLES}
      renderDenied={(user) => <SellerDenied userName={user.name} />}
    >
      <DashboardLayout />
    </RoleGuard>
  );
}
