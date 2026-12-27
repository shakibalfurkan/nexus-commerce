"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ERROR_CODES } from "@nexus/contracts";
import { isActionError } from "@/lib/actionError";

/**
 * Shared browser-side handling for auth mutation errors.
 *
 * `403 EMAIL_NOT_VERIFIED` is returned by protected commerce endpoints
 * (checkout, shop creation). Any screen using this handler routes those errors
 * to the email OTP screen instead of showing a dead end.
 */
export function useAuthErrorHandler() {
  const router = useRouter();

  return useCallback(
    (error: unknown, options?: { silent?: boolean }): string => {
      if (
        isActionError(error) &&
        error.code === ERROR_CODES.EMAIL_NOT_VERIFIED
      ) {
        if (!options?.silent) {
          toast.info("Verify your email address to continue.");
        }
        router.push("/verify-email");
        return error.message;
      }

      const message = isActionError(error)
        ? error.message
        : "Something went wrong. Please try again.";
      if (!options?.silent) toast.error(message);
      return message;
    },
    [router],
  );
}
