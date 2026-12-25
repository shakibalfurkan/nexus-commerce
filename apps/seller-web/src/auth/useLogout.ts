import { useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { isAuthApiError } from "@nexus/auth-client";
import { useAuth } from "./AppProviders";

export function useLogout() {
  const { auth, queryClient } = useAuth();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: () => auth.logout(),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Signed out.");
      navigate("/login?logout=success", { replace: true });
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
