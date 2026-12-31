import { Link, type ErrorComponentProps } from "@tanstack/react-router";
import { buttonVariants } from "@nexus/ui/components/button";
import { RouteError as RouteErrorContent } from "@nexus/web-shared/components/RouteError";

export function RouteError({ error, reset }: ErrorComponentProps) {
  return (
    <RouteErrorContent
      error={error}
      onRetry={reset}
      homeLink={
        <Link
          to="/"
          className={buttonVariants({
            variant: "outline",
            className: "w-full",
          })}
        >
          Go to dashboard
        </Link>
      }
    />
  );
}
