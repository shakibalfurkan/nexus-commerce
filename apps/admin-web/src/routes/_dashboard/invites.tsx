import { createFileRoute } from "@tanstack/react-router";
import { AuthLayout } from "@/app/layouts/AuthLayout";
import { InvitesPage } from "@/features/invites/pages/InvitesPage";

export const Route = createFileRoute("/_dashboard/invites")({
  component: InvitesRoute,
});

function InvitesRoute() {
  return (
    <AuthLayout>
      <InvitesPage />
    </AuthLayout>
  );
}
