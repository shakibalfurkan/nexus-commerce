"use client";

import Link from "next/link";
import { Alert } from "@nexus/ui/components/alert";
import { Button, buttonVariants } from "@nexus/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@nexus/ui/components/card";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const message = error.message || "Something went wrong. Please try again.";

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
            <Button type="button" className="w-full" onClick={reset}>
              Try again
            </Button>
            <Link
              href="/"
              className={buttonVariants({
                variant: "outline",
                className: "w-full",
              })}
            >
              Go to storefront
            </Link>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
