import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNextPath } from "@nexus/contracts";
import { getCurrentUser } from "@/features/auth/server/currentUser";
import { LoginForm } from "@/features/auth/components/LoginForm";
import {
  firstSearchParam,
  hasSearchFlag,
  type PageSearchParams,
} from "@/lib/searchParams";

export const metadata: Metadata = {
  title: "Sign in",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(firstSearchParam(params.next), "/account");
  const user = await getCurrentUser();
  if (user) redirect(nextPath);

  return (
    <LoginForm
      nextPath={nextPath}
      banners={{
        reset: hasSearchFlag(params, "reset"),
        restored: hasSearchFlag(params, "restored"),
        logout: hasSearchFlag(params, "logout"),
        deleted: hasSearchFlag(params, "deleted"),
      }}
    />
  );
}
