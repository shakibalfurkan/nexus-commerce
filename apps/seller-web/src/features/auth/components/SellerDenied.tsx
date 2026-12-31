import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { env } from "../../../../env";
import { AuthCard } from "@nexus/web-shared/components/AuthCard";

export function SellerDenied({ userName }: { userName: string }) {
  const customerAppUrl = env.VITE_CUSTOMER_APP_URL.replace(/\/+$/, "");
  return (
    <AuthCard
      title="Seller access required"
      description={`${userName}, this account does not have seller access.`}
    >
      <Alert variant="warning">
        We signed this browser session out of the seller dashboard. To sell on
        Nexus, become a seller from your customer account, then sign in here
        once more.
      </Alert>
      <a
        href={`${customerAppUrl}/become-seller`}
        className={buttonVariants({ className: "w-full" })}
      >
        Become a seller
      </a>
      <a
        href={`${customerAppUrl}/login`}
        className={buttonVariants({ variant: "outline", className: "w-full" })}
      >
        Go to customer sign in
      </a>
    </AuthCard>
  );
}
