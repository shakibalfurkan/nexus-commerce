import { createFileRoute, Outlet } from "@tanstack/react-router";
import { SELLER_ROLES } from "@nexus/contracts";
import { RoleGuard } from "@/app/RoleGuard";
import { PageLoader } from "@nexus/web-shared/components/PageLoader";
import { SellerDenied } from "@/features/auth/components/SellerDenied";
import { createRoleGuardBeforeLoad } from "@/features/auth/guards";

export const Route = createFileRoute("/_dashboard")({
  pendingComponent: PageLoader,
  beforeLoad: createRoleGuardBeforeLoad(SELLER_ROLES),
  component: DashboardRoute,
});

function DashboardRoute() {
  return (
    <RoleGuard
      allowedRoles={SELLER_ROLES}
      renderDenied={(user) => <SellerDenied userName={user.name} />}
    >
      <Outlet />
    </RoleGuard>
  );
}
