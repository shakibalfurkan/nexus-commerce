"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  resetPasswordFormSchema,
  type ResetPasswordFormInput,
} from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { resetPasswordAction } from "../actions";
import { isActionError, unwrapResult } from "@/lib/actionError";
import { AuthCard } from "./AuthCard";
import { AuthTextField } from "./AuthField";

export function ResetPasswordForm({ resetToken }: { resetToken: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ResetPasswordFormInput>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: {
      resetToken,
      newPassword: "",
      confirmPassword: "",
    },
  });

  const mutation = useMutation({
    mutationFn: async (values: ResetPasswordFormInput) =>
      unwrapResult(await resetPasswordAction(values)),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Password reset. Sign in with your new password.");
      router.replace("/login?reset=success");
      router.refresh();
    },
    onError: (error) => {
      if (!isActionError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError(message);
        toast.error(message);
        return;
      }
      if (error.fieldErrors.newPassword) {
        setError("newPassword", {
          type: "server",
          message: error.fieldErrors.newPassword,
        });
      }
      if (error.fieldErrors.confirmPassword) {
        setError("confirmPassword", {
          type: "server",
          message: error.fieldErrors.confirmPassword,
        });
      }
      if (error.fieldErrors.resetToken) {
        setError("resetToken", {
          type: "server",
          message: error.fieldErrors.resetToken,
        });
      }
      setServerError(error.message);
      toast.error(error.message);
    },
  });

  return (
    <AuthCard
      title="Reset your password"
      description="Choose a new password. This signs out every other session."
      footer={
        <Link href="/login" className="underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      }
    >
      {serverError ? <Alert variant="destructive">{serverError}</Alert> : null}
      <form
        className="space-y-4"
        noValidate
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <input type="hidden" {...register("resetToken")} />
        <AuthTextField
          id="reset-new-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          description="At least 8 characters with upper, lower, number and symbol."
          error={errors.newPassword?.message}
          registration={register("newPassword")}
        />
        <AuthTextField
          id="reset-confirm-password"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          registration={register("confirmPassword")}
        />
        <Button
          type="submit"
          className="h-9 w-full"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Resetting password…" : "Reset password"}
        </Button>
      </form>
    </AuthCard>
  );
}
