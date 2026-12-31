import { createFileRoute, redirect } from "@tanstack/react-router";
import { authClient } from "@/features/auth/authClient";
import { decideGuestGuard } from "@/features/auth/guards";
import { RegisterPage } from "@/features/auth/pages/RegisterPage";
import { AuthFormSkeleton } from "@nexus/web-shared/components/AuthCard";

export const Route = createFileRoute("/_auth/register")({
  pendingComponent: AuthFormSkeleton,
  beforeLoad: async () => {
    await authClient.ensureSession();
    if (decideGuestGuard(authClient.store.getState()) === "redirect-home") {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: RegisterPage,
});
