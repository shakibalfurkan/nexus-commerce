import { useEffect, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import type { UserResponse } from "@nexus/contracts";
import { authClient } from "@/features/auth/authClient";
import { CURRENT_USER_QUERY_KEY } from "@/features/auth/useCurrentUser";
import { queryClient } from "@/lib/queryClient";

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    const unsubscribe = authClient.store.subscribe((state, previous) => {
      if (state.status === "authenticated" && state.user) {
        if (
          previous.user &&
          previous.user.id !== state.user.id &&
          previous.status === "authenticated"
        ) {
          queryClient.clear();
        }
        queryClient.setQueryData<UserResponse>(
          CURRENT_USER_QUERY_KEY,
          state.user,
        );
        return;
      }
      if (
        state.status === "unauthenticated" &&
        previous.status !== "unauthenticated"
      ) {
        queryClient.clear();
      }
    });

    void authClient.ensureSession();

    return unsubscribe;
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
