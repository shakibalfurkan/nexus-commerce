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
import { authClient } from "../../auth/authClient";
import { useCurrentUser } from "../../auth/useCurrentUser";
import { useLogout } from "../../auth/useLogout";

export function AdminDashboardPage() {
  const storeUser = useAuthSession(authClient, (state) => state.user);
  const { data } = useCurrentUser();
  const user = data ?? storeUser;
  const logout = useLogout();

  if (!user) return null;

  const isSuperAdmin = user.role.includes(USER_ROLES.SUPER_ADMIN);

  return (
    <main className="min-h-screen bg-muted/30">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Admin dashboard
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
                Verify your email to finish securing your admin account.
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
            <CardTitle>Administrator profile</CardTitle>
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
              {isSuperAdmin ? (
                <Badge variant="success">Super admin</Badge>
              ) : (
                <Badge variant="warning">Admin</Badge>
              )}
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
            <CardTitle>Team access</CardTitle>
            <CardDescription>
              {isSuperAdmin
                ? "Invite a new administrator. Invites are single-use and expire after 24 hours."
                : "Only super admins can create admin invites."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isSuperAdmin ? (
              <Link to="/invites" className={buttonVariants()}>
                Invite an admin
              </Link>
            ) : (
              <p className="text-sm text-muted-foreground">
                Ask a super admin to invite new administrators.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
