import type { ReactNode } from "react";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@nexus/ui/components/card";

export function RouteError({
  error,
  onRetry,
  homeLink,
}: {
  error: unknown;
  onRetry: () => void;
  homeLink: ReactNode;
}) {
  const message =
    error instanceof Error && error.message
      ? error.message
      : "Something went wrong. Please try again.";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-muted/30 px-4 py-12">
      <div className="w-full max-w-md">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Something went wrong</CardTitle>
            <CardDescription>
              This page could not be loaded. Try again or return home.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert variant="destructive">{message}</Alert>
            <button
              type="button"
              className={buttonVariants({ className: "w-full" })}
              onClick={onRetry}
            >
              Try again
            </button>
            {homeLink}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
