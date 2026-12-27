import { Badge } from "@nexus/ui/components/badge";
import { buttonVariants } from "@nexus/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@nexus/ui/components/card";
import Link from "next/link";
import { getCurrentUser } from "@/features/auth/server/currentUser";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-16">
        <header className="flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-muted-foreground">
            customer-web
          </p>
          <nav className="flex items-center gap-2">
            {user ? (
              <Link
                href="/account"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                My account
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  className={buttonVariants({ size: "sm" })}
                >
                  Create account
                </Link>
              </>
            )}
          </nav>
        </header>

        <div className="space-y-3">
          <h1 className="text-4xl font-semibold tracking-tight">
            Nexus Storefront
          </h1>
          <p className="max-w-2xl text-base leading-7 text-muted-foreground">
            A modern marketplace for customers and independent sellers. Sign in
            to manage your account, verify your email, or become a seller.
          </p>
        </div>

        {user ? (
          <Card>
            <CardHeader>
              <CardTitle>Welcome back, {user.name}</CardTitle>
              <CardDescription>
                You are signed in as {user.email}.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2">
              <Badge variant="success">Signed in</Badge>
              {user.emailVerifiedAt ? (
                <Badge variant="outline">Email verified</Badge>
              ) : (
                <Badge variant="warning">Email not verified</Badge>
              )}
              <Link
                href="/account"
                className={buttonVariants({ size: "sm", className: "ml-auto" })}
              >
                Go to account
              </Link>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Get started</CardTitle>
              <CardDescription>
                Create an account to shop, check out, and open your own shop.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Link href="/register" className={buttonVariants()}>
                Create account
              </Link>
              <Link
                href="/login"
                className={buttonVariants({ variant: "outline" })}
              >
                Sign in
              </Link>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
