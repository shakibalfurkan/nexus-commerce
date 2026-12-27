import type { AuthApiError } from "@nexus/auth-client";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { AuthCard } from "./AuthCard";

export function SessionErrorCard({
  error,
  onRetry,
}: {
  error: AuthApiError;
  onRetry: () => void;
}) {
  return (
    <AuthCard
      title="We could not verify your session"
      description="Check your connection and try again."
    >
      <Alert variant="destructive">{error.message}</Alert>
      <button
        type="button"
        className={buttonVariants({ className: "w-full" })}
        onClick={onRetry}
      >
        Try again
      </button>
    </AuthCard>
  );
}
