import { Link } from "@tanstack/react-router";
import { buttonVariants } from "@nexus/ui/components/button";

export function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-muted/30 px-4 py-12">
      <div className="w-full max-w-md space-y-4 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          Page not found
        </h1>
        <p className="text-sm text-muted-foreground">
          The page you are looking for does not exist.
        </p>
        <Link to="/" className={buttonVariants({ className: "w-full" })}>
          Go to dashboard
        </Link>
      </div>
    </main>
  );
}
