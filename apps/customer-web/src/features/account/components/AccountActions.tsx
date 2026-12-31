"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { deleteAccountAction, logoutAction } from "@/features/auth/actions";
import { isActionError, unwrapResult } from "@/lib/actionError";

export function AccountActions() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const logoutMutation = useMutation({
    mutationFn: async () => unwrapResult(await logoutAction()),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Signed out.");
      router.replace("/login?logout=success");
      router.refresh();
    },
    onError: (error) => {
      // The server action clears local cookies even when upstream revocation
      // fails, so the browser must still leave private UI behind.
      queryClient.clear();
      toast.error(
        isActionError(error)
          ? error.message
          : "Signed out locally, but the server could not be reached.",
      );
      router.replace("/login?logout=success");
      router.refresh();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => unwrapResult(await deleteAccountAction()),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Your account was deleted.");
      router.replace("/login?deleted=success");
      router.refresh();
    },
    onError: (error) => {
      if (isActionError(error) && error.status === 401) {
        router.replace("/login?next=/account");
        return;
      }
      const message = isActionError(error)
        ? error.message
        : "Could not delete your account. Please try again.";
      setDeleteError(message);
      toast.error(message);
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Sign out</p>
          <p className="text-sm text-muted-foreground">
            End this session on this device.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={logoutMutation.isPending}
          onClick={() => logoutMutation.mutate()}
        >
          {logoutMutation.isPending ? "Signing out…" : "Sign out"}
        </Button>
      </div>

      <div className="border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-destructive">
              Delete account
            </p>
            <p className="text-sm text-muted-foreground">
              Your account is deactivated and can be restored for 30 days.
            </p>
          </div>
          {!confirmingDelete ? (
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setDeleteError(null);
                setConfirmingDelete(true);
              }}
            >
              Delete account
            </Button>
          ) : null}
        </div>

        {confirmingDelete ? (
          <div className="mt-4 space-y-3">
            <Alert variant="warning">
              Deleting your account signs you out everywhere. Self-deleted
              accounts can be restored within 30 days using the restore flow.
            </Alert>
            {deleteError ? (
              <Alert variant="destructive">{deleteError}</Alert>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="destructive"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
              >
                {deleteMutation.isPending
                  ? "Deleting account…"
                  : "Yes, delete my account"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={deleteMutation.isPending}
                onClick={() => setConfirmingDelete(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
