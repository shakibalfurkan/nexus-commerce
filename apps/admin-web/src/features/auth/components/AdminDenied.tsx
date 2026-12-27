import { Link } from "@tanstack/react-router";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { AuthCard } from "@nexus/web-shared/components/AuthCard";

export function AdminDenied() {
  return (
    <AuthCard
      title="Admin access required"
      description="This account cannot access the admin dashboard."
    >
      <Alert variant="warning">
        We signed this browser session out of the admin dashboard. Admin
        accounts are created by invite only.
      </Alert>
      <Link to="/login" className={buttonVariants({ className: "w-full" })}>
        Go to admin sign in
      </Link>
    </AuthCard>
  );
}
