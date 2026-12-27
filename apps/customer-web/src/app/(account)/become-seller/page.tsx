import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { USER_ROLES } from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { env } from "@/env";
import { getCurrentUser } from "@/features/auth/server/currentUser";
import { AuthCard } from "@/features/auth/components/AuthCard";
import { BecomeSellerForm } from "@/features/sellerOnboarding/components/BecomeSellerForm";

export const metadata: Metadata = {
  title: "Become a seller",
};
export const dynamic = "force-dynamic";

export default async function BecomeSellerPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/become-seller");

  const isSeller = user.role.includes(USER_ROLES.SELLER);
  const sellerLoginUrl = `${env.NEXT_PUBLIC_SELLER_APP_URL.replace(/\/+$/, "")}/login`;

  if (isSeller) {
    return (
      <AuthCard
        title="You're already a seller"
        description="Your account already has seller access."
        footer={
          <Link href="/account" className="underline-offset-4 hover:underline">
            Back to account
          </Link>
        }
      >
        <a
          href={sellerLoginUrl}
          className={buttonVariants({ className: "w-full" })}
        >
          Sign in to seller dashboard
        </a>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Become a seller"
      description={`Attach seller access to ${user.email}. Your customer account stays the same.`}
      footer={
        <Link href="/account" className="underline-offset-4 hover:underline">
          Back to account
        </Link>
      }
    >
      {!user.emailVerifiedAt ? (
        <Alert variant="warning">
          You can still become a seller, but you will need to verify your email
          before opening a shop.
        </Alert>
      ) : null}
      <BecomeSellerForm />
    </AuthCard>
  );
}
