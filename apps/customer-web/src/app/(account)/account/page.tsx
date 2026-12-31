import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@nexus/ui/components/alert";
import { Badge } from "@nexus/ui/components/badge";
import { buttonVariants } from "@nexus/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@nexus/ui/components/card";
import { USER_ROLES } from "@nexus/contracts";
import { env } from "@/env";
import { getCurrentUser } from "@/features/auth/server/currentUser";
import { AccountActions } from "@/features/account/components/AccountActions";

export const metadata: Metadata = {
  title: "My account",
};
export const dynamic = "force-dynamic";

function sellerDashboardUrl(path = "/login"): string {
  const base = env.NEXT_PUBLIC_SELLER_APP_URL.replace(/\/+$/, "");
  return `${base}${path}`;
}

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account");

  const isSeller = user.role.includes(USER_ROLES.SELLER);

  return (
    <main className="min-h-screen bg-muted/30">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-12">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              My account
            </h1>
            <p className="text-sm text-muted-foreground">
              Manage your profile, verification and seller access.
            </p>
          </div>
          <Link
            href="/"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Storefront
          </Link>
        </div>

        {!user.emailVerifiedAt ? (
          <Alert variant="warning">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Verify your email to check out and open a shop.</span>
              <Link
                href="/verify-email"
                className={buttonVariants({ size: "sm" })}
              >
                Verify email
              </Link>
            </div>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>Your account details</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid gap-1">
              <span className="text-muted-foreground">Name</span>
              <span className="font-medium">{user.name}</span>
            </div>
            <div className="grid gap-1">
              <span className="text-muted-foreground">Email</span>
              <span className="font-medium">{user.email}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Roles</span>
              {user.role.map((role) => (
                <Badge key={role} variant="outline">
                  {role}
                </Badge>
              ))}
              {user.emailVerifiedAt ? (
                <Badge variant="success">Email verified</Badge>
              ) : (
                <Badge variant="warning">Email not verified</Badge>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              {isSeller ? "Seller dashboard" : "Start selling"}
            </CardTitle>
            <CardDescription>
              {isSeller
                ? "Your account has the seller role. Sign in on the seller dashboard to manage your shop."
                : "Attach the seller role to your customer account and open your own shop."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isSeller ? (
              <a
                href={sellerDashboardUrl("/login")}
                className={buttonVariants()}
              >
                Open seller dashboard
              </a>
            ) : (
              <Link href="/become-seller" className={buttonVariants()}>
                Become a seller
              </Link>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Session</CardTitle>
            <CardDescription>Sign out or delete your account.</CardDescription>
          </CardHeader>
          <CardContent>
            <AccountActions />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
