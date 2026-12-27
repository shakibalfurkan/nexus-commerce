import { createFileRoute, redirect } from "@tanstack/react-router";
import { authClient } from "@/features/auth/authClient";
import { decideGuestGuard } from "@/features/auth/guards";
import { AdminLoginPage } from "@/features/auth/pages/AdminLoginPage";
import { AuthFormSkeleton } from "@nexus/web-shared/components/AuthCard";
import { loginSearchSchema } from "@/features/auth/schemas";

export const Route = createFileRoute("/_auth/login")({
  validateSearch: loginSearchSchema,
  pendingComponent: AuthFormSkeleton,
  beforeLoad: async () => {
    await authClient.ensureSession();
    if (decideGuestGuard(authClient.store.getState()) === "redirect-home") {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: LoginRoute,
});

function LoginRoute() {
  const search = Route.useSearch();
  return <AdminLoginPage search={search} />;
}
