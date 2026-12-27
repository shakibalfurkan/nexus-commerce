import { useQuery } from "@tanstack/react-query";
import { useAuthSession } from "@nexus/auth-client";
import { authClient } from "./authClient";

export const CURRENT_USER_QUERY_KEY = ["auth", "user"] as const;

export function useCurrentUser() {
  const status = useAuthSession(authClient, (state) => state.status);
  return useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: () => authClient.fetchMe(),
    enabled: status === "authenticated",
    staleTime: 30_000,
    retry: false,
  });
}
