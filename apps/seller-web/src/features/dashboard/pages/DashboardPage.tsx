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
import { PageHeader } from "@nexus/web-shared/components/PageHeader";
import { authClient } from "../../auth/authClient";

export function DashboardPage() {
  const user = useAuthSession(authClient, (state) => state.user);

  if (!user) return null;

  const isSeller = user.role.includes(USER_ROLES.SELLER);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title="Seller dashboard"
        description={`Welcome back, ${user.name}.`}
      />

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
            <span className="font-medium break-words">{user.email}</span>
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
    </div>
  );
}
