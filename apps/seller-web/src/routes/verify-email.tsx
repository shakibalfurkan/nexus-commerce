import { createFileRoute } from "@tanstack/react-router";
import { SELLER_ROLES } from "@nexus/contracts";
import { AuthLayout } from "@/app/layouts/AuthLayout";
import { RoleGuard } from "@/app/RoleGuard";
import { PageLoader } from "@nexus/web-shared/components/PageLoader";
import { SellerDenied } from "@/features/auth/components/SellerDenied";
import { VerifyEmailPage } from "@/features/auth/pages/VerifyEmailPage";
import { createRoleGuardBeforeLoad } from "@/features/auth/guards";
import { verifyEmailSearchSchema } from "@/features/auth/schemas";

export const Route = createFileRoute("/verify-email")({
  validateSearch: verifyEmailSearchSchema,
  pendingComponent: PageLoader,
  beforeLoad: createRoleGuardBeforeLoad(SELLER_ROLES),
  component: VerifyEmailRoute,
});

function VerifyEmailRoute() {
  const search = Route.useSearch();
  return (
    <RoleGuard
      allowedRoles={SELLER_ROLES}
      renderDenied={(user) => <SellerDenied userName={user.name} />}
    >
      <AuthLayout>
        <VerifyEmailPage search={search} />
      </AuthLayout>
    </RoleGuard>
  );
}
