import type { ReactNode } from "react";
import { AuthFormSkeleton } from "@nexus/web-shared/components/AuthCard";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-muted/30 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <p className="text-sm font-semibold tracking-tight text-foreground">
            Nexus Seller
          </p>
        </div>
        {children}
      </div>
    </main>
  );
}

export function AuthLayoutPending() {
  return (
    <AuthLayout>
      <AuthFormSkeleton />
    </AuthLayout>
  );
}
