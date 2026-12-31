import { createFileRoute } from "@tanstack/react-router";
import { AdminDashboardPage } from "@/features/dashboard/pages/DashboardPage";

export const Route = createFileRoute("/_dashboard/")({
  component: AdminDashboardPage,
});
