import { createFileRoute } from "@tanstack/react-router";
import { AcceptInvitePage } from "@/features/auth/pages/AcceptInvitePage";
import { acceptInviteSearchSchema } from "@/features/auth/schemas";

export const Route = createFileRoute("/_auth/accept-invite")({
  validateSearch: acceptInviteSearchSchema,
  component: AcceptInviteRoute,
});

function AcceptInviteRoute() {
  const search = Route.useSearch();
  return <AcceptInvitePage search={search} />;
}
