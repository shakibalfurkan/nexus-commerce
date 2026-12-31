import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { getCurrentUser } from "@/features/auth/server/currentUser";
import { VerifyEmailForm } from "@/features/auth/components/VerifyEmailForm";
import { AuthCard } from "@/features/auth/components/AuthCard";
import { hasSearchFlag, type PageSearchParams } from "@/lib/searchParams";

export const metadata: Metadata = {
  title: "Verify email",
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const params = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/verify-email");

  return (
    <AuthCard
      title="Verify your email"
      description={`We need to confirm ${user.email} before you can check out or open a shop.`}
      footer={
        <Link href="/account" className="underline-offset-4 hover:underline">
          Back to account
        </Link>
      }
    >
      {user.emailVerifiedAt ? (
        <div className="space-y-4">
          <Alert variant="success">Your email address is verified.</Alert>
          <Link
            href="/account"
            className={buttonVariants({ className: "w-full" })}
          >
            Go to account
          </Link>
        </div>
      ) : (
        <VerifyEmailForm
          email={user.email}
          justRegistered={hasSearchFlag(params, "welcome")}
        />
      )}
    </AuthCard>
  );
}
