import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { isAuthApiError } from "@nexus/auth-client";
import { queryClient } from "@/lib/queryClient";
import { authClient } from "./authClient";

export function useLogout() {
  const navigate = useNavigate();

  return useMutation({
    mutationFn: () => authClient.logout(),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Signed out.");
      navigate({
        to: "/login",
        search: { logout: "success" },
        replace: true,
      });
    },
    onError: (error) => {
      toast.error(
        isAuthApiError(error)
          ? error.message
          : "Could not sign out. Please try again.",
      );
    },
  });
}

export function authErrorMessage(error: unknown, fallback: string): string {
  return isAuthApiError(error) ? error.message : fallback;
}
