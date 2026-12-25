import type { Metadata } from "next";
import { RestoreAccountForm } from "@/features/auth/components/RestoreAccountForm";
import {
  firstSearchParam,
  type PageSearchParams,
} from "@/lib/searchParams";

export const metadata: Metadata = {
  title: "Restore account",
};

export default async function RestoreAccountPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const params = await searchParams;
  const email = firstSearchParam(params.email)?.trim().slice(0, 254);
  return <RestoreAccountForm {...(email ? { initialEmail: email } : {})} />;
}
