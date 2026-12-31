import { createFileRoute } from "@tanstack/react-router";
import { RestorePage } from "@/features/auth/pages/RestorePage";
import { restoreSearchSchema } from "@/features/auth/schemas";

export const Route = createFileRoute("/_auth/restore")({
  validateSearch: restoreSearchSchema,
  component: RestoreRoute,
});

function RestoreRoute() {
  const search = Route.useSearch();
  return <RestorePage search={search} />;
}
