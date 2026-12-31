import { Link } from "@tanstack/react-router";
import { buttonVariants } from "@nexus/ui/components/button";
import { NotFound as NotFoundContent } from "@nexus/web-shared/components/NotFound";

export function NotFound() {
  return (
    <NotFoundContent
      homeLink={
        <Link to="/" className={buttonVariants({ className: "w-full" })}>
          Go to dashboard
        </Link>
      }
    />
  );
}
