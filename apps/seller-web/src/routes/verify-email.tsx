import {
  createFileRoute,
  Navigate,
  redirect,
  useLocation,
} from "@tanstack/react-router";
import { SELLER_ROLES } from "@nexus/contracts";
import { AuthLayout } from "@/app/layouts/AuthLayout";
import { PageLoader } from "@nexus/web-shared/components/PageLoader";
import { authClient } from "@/features/auth/authClient";
import { decideRoleGuard, useRoleGuard } from "@/features/auth/guards";
import { SessionErrorCard } from "@nexus/web-shared/components/SessionErrorCard";
import { SellerDenied } from "@/features/auth/components/SellerDenied";
import { VerifyEmailPage } from "@/features/auth/pages/VerifyEmailPage";
import { verifyEmailSearchSchema } from "@/features/auth/schemas";

export const Route = createFileRoute("/verify-email")({
  validateSearch: verifyEmailSearchSchema,
  pendingComponent: PageLoader,
  beforeLoad: async ({ location }) => {
    await authClient.ensureSession();
    const decision = decideRoleGuard(authClient.store.getState(), SELLER_ROLES);
    if (decision.kind === "redirect-login") {
      throw redirect({
        to: "/login",
        state: { from: `${location.pathname}${location.searchStr}` },
        replace: true,
      });
    }
  },
  component: VerifyEmailRoute,
});

function VerifyEmailRoute() {
  const search = Route.useSearch();
  const location = useLocation();
  const { decision, deniedUser } = useRoleGuard(SELLER_ROLES);

  if (deniedUser) {
    return (
      <AuthLayout>
        <SellerDenied userName={deniedUser.name} />
      </AuthLayout>
    );
  }

  if (decision.kind === "loading" || decision.kind === "denied") {
    return <PageLoader />;
  }

  if (decision.kind === "session-error") {
    return (
      <AuthLayout>
        <SessionErrorCard
          error={decision.error}
          onRetry={() => void authClient.hydrate()}
        />
      </AuthLayout>
    );
  }

  if (decision.kind === "redirect-login") {
    return (
      <Navigate
        to="/login"
        state={{ from: `${location.pathname}${location.searchStr}` }}
        replace
      />
    );
  }

  return (
    <AuthLayout>
      <VerifyEmailPage search={search} />
    </AuthLayout>
  );
}
