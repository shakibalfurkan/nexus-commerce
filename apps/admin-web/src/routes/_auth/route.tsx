import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AuthLayout, AuthLayoutPending } from "@/app/layouts/AuthLayout";

export const Route = createFileRoute("/_auth")({
  pendingComponent: AuthLayoutPending,
  component: AuthRoute,
});

function AuthRoute() {
  return (
    <AuthLayout>
      <Outlet />
    </AuthLayout>
  );
}
