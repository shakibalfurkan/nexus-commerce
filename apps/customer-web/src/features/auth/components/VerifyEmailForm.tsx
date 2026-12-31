"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { verifyEmailSchema, type VerifyEmailInput } from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { resendEmailVerificationAction, verifyEmailAction } from "../actions";
import { isActionError, unwrapResult } from "@/lib/actionError";
import { AuthTextField } from "./AuthField";

export function VerifyEmailForm({
  email,
  justRegistered,
}: {
  email: string;
  justRegistered?: boolean;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<VerifyEmailInput>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: { otp: "" },
  });

  const verifyMutation = useMutation({
    mutationFn: async (values: VerifyEmailInput) =>
      unwrapResult(await verifyEmailAction(values)),
    onSuccess: (user) => {
      toast.success(
        user.emailVerifiedAt ? "Email verified." : "Email verified.",
      );
      router.replace("/account");
      router.refresh();
    },
    onError: (error) => {
      if (isActionError(error)) {
        if (error.fieldErrors.otp) {
          setError("otp", { type: "server", message: error.fieldErrors.otp });
        }
        if (error.status === 401) {
          toast.error("Your session expired. Please sign in again.");
          router.replace("/login?next=/verify-email");
          return;
        }
        setServerError(error.message);
        toast.error(error.message);
        return;
      }
      const message = "Something went wrong. Please try again.";
      setServerError(message);
      toast.error(message);
    },
  });

  const resendMutation = useMutation({
    mutationFn: async () => unwrapResult(await resendEmailVerificationAction()),
    onSuccess: () => {
      toast.success("A new verification code is on its way.");
    },
    onError: (error) => {
      if (isActionError(error) && error.status === 401) {
        toast.error("Your session expired. Please sign in again.");
        router.replace("/login?next=/verify-email");
        return;
      }
      toast.error(
        isActionError(error)
          ? error.message
          : "Could not resend the code. Please try again.",
      );
    },
  });

  return (
    <div className="space-y-4">
      {justRegistered ? (
        <Alert variant="success">
          Account created. We sent a 6-digit verification code to your email.
        </Alert>
      ) : (
        <Alert variant="default">
          Enter the 6-digit code we sent to{" "}
          <span className="font-medium">{email}</span>.
        </Alert>
      )}
      {serverError ? <Alert variant="destructive">{serverError}</Alert> : null}

      <form
        className="space-y-4"
        noValidate
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          verifyMutation.mutate(values);
        })}
      >
        <AuthTextField
          id="verify-otp"
          label="Verification code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          maxLength={6}
          description="The code expires after a short time. You can request a new one."
          error={errors.otp?.message}
          registration={register("otp")}
        />
        <Button
          type="submit"
          className="h-9 w-full"
          disabled={verifyMutation.isPending}
        >
          {verifyMutation.isPending ? "Verifying…" : "Verify email"}
        </Button>
      </form>

      <div className="flex items-center justify-between gap-3 text-sm">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={resendMutation.isPending}
          onClick={() => resendMutation.mutate()}
        >
          {resendMutation.isPending ? "Sending…" : "Resend code"}
        </Button>
        <button
          type="button"
          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          onClick={() => router.push("/account")}
        >
          Skip for now
        </button>
      </div>
    </div>
  );
}
