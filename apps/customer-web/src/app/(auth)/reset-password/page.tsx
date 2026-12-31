import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { ResetPasswordForm } from "@/features/auth/components/ResetPasswordForm";
import { AuthCard } from "@/features/auth/components/AuthCard";
import { firstSearchParam, type PageSearchParams } from "@/lib/searchParams";

export const metadata: Metadata = {
  title: "Reset password",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const params = await searchParams;
  const resetToken = firstSearchParam(params.resetToken)?.trim() ?? "";

  if (!resetToken) {
    return (
      <AuthCard
        title="Invalid reset link"
        description="This password reset link is incomplete."
      >
        <Alert variant="destructive">
          The reset link is missing its token. Request a new one to continue.
        </Alert>
        <Link
          href="/forgot-password"
          className={buttonVariants({ className: "w-full" })}
        >
          Request a new link
        </Link>
        <Link
          href="/login"
          className={buttonVariants({
            variant: "outline",
            className: "w-full",
          })}
        >
          Back to sign in
        </Link>
      </AuthCard>
    );
  }

  return <ResetPasswordForm resetToken={resetToken} />;
}
