import { Link } from "@tanstack/react-router";
import { USER_ROLES } from "@nexus/contracts";
import { useAuthSession } from "@nexus/auth-client";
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
import { env } from "../../../../env";
import { authClient } from "../../auth/authClient";
import { useCurrentUser } from "../../auth/useCurrentUser";
import { useLogout } from "../../auth/useLogout";

export function DashboardPage() {
  const storeUser = useAuthSession(authClient, (state) => state.user);
  const { data } = useCurrentUser();
  const user = data ?? storeUser;
  const logout = useLogout();
  const customerAppUrl = env.VITE_CUSTOMER_APP_URL.replace(/\/+$/, "");

  if (!user) return null;

  const isSeller = user.role.includes(USER_ROLES.SELLER);

  return (
    <main className="min-h-screen bg-muted/30">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Seller dashboard
            </h1>
            <p className="text-sm text-muted-foreground">
              Welcome back, {user.name}.
            </p>
          </div>
          <button
            type="button"
            className={buttonVariants({ variant: "outline", size: "sm" })}
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            {logout.isPending ? "Signing out…" : "Sign out"}
          </button>
        </div>

        {!user.emailVerifiedAt ? (
          <Alert variant="warning">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                Verify your email before opening a shop or accepting payouts.
              </span>
              <Link
                to="/verify-email"
                className={buttonVariants({ size: "sm" })}
              >
                Verify email
              </Link>
            </div>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Your seller account</CardTitle>
            <CardDescription>Identity and access</CardDescription>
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
              {isSeller ? (
                <Badge variant="success">Seller access</Badge>
              ) : (
                <Badge variant="destructive">No seller access</Badge>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Storefront account</CardTitle>
            <CardDescription>
              Your single Nexus identity also works on the customer storefront.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <a
              href={customerAppUrl}
              className={buttonVariants({ variant: "outline" })}
            >
              Open customer storefront
            </a>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
