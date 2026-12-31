"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  restoreRequestSchema,
  restoreVerifySchema,
  type RestoreRequestInput,
  type RestoreVerifyInput,
} from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { requestRestoreAction, verifyRestoreAction } from "../actions";
import { isActionError, unwrapResult } from "@/lib/actionError";
import { AuthCard } from "./AuthCard";
import { AuthTextField } from "./AuthField";

export function RestoreAccountForm({
  initialEmail,
}: {
  initialEmail?: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"request" | "verify">("request");
  const [requestedEmail, setRequestedEmail] = useState(initialEmail ?? "");
  const [serverError, setServerError] = useState<string | null>(null);

  const requestForm = useForm<RestoreRequestInput>({
    resolver: zodResolver(restoreRequestSchema),
    defaultValues: { email: initialEmail ?? "" },
  });
  const verifyForm = useForm<RestoreVerifyInput>({
    resolver: zodResolver(restoreVerifySchema),
    defaultValues: { email: initialEmail ?? "", otp: "" },
  });

  const requestMutation = useMutation({
    mutationFn: async (values: RestoreRequestInput) =>
      unwrapResult(await requestRestoreAction(values)),
    onSuccess: (_data, values) => {
      const email = values.email.trim().toLowerCase();
      setRequestedEmail(email);
      verifyForm.setValue("email", email, { shouldValidate: false });
      setStep("verify");
      setServerError(null);
      toast.info(
        "If a restorable account exists for that email, we sent a verification code.",
      );
    },
    onError: (error) => {
      if (isActionError(error)) {
        if (error.fieldErrors.email) {
          requestForm.setError("email", {
            type: "server",
            message: error.fieldErrors.email,
          });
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

  const verifyMutation = useMutation({
    mutationFn: async (values: RestoreVerifyInput) =>
      unwrapResult(await verifyRestoreAction(values)),
    onSuccess: () => {
      toast.success("Account restored. Sign in with your password.");
      router.replace("/login?restored=success");
      router.refresh();
    },
    onError: (error) => {
      if (isActionError(error)) {
        if (error.fieldErrors.otp) {
          verifyForm.setError("otp", {
            type: "server",
            message: error.fieldErrors.otp,
          });
        }
        if (error.fieldErrors.email) {
          verifyForm.setError("email", {
            type: "server",
            message: error.fieldErrors.email,
          });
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

  if (step === "verify") {
    const { errors } = verifyForm.formState;
    return (
      <AuthCard
        title="Verify your identity"
        description="Enter the 6-digit restore code sent to your email."
        footer={
          <Link href="/login" className="underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        }
      >
        <Alert variant="default">
          If <span className="font-medium">{requestedEmail}</span> belongs to a
          self-deleted account within the 30-day restore window, a code is on
          its way.
        </Alert>
        {serverError ? (
          <Alert variant="destructive">{serverError}</Alert>
        ) : null}
        <form
          className="space-y-4"
          noValidate
          onSubmit={verifyForm.handleSubmit((values) => {
            setServerError(null);
            verifyMutation.mutate(values);
          })}
        >
          <input type="hidden" {...verifyForm.register("email")} />
          <AuthTextField
            id="restore-otp"
            label="Restore code"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            maxLength={6}
            error={errors.otp?.message}
            registration={verifyForm.register("otp")}
          />
          <Button
            type="submit"
            className="h-9 w-full"
            disabled={verifyMutation.isPending}
          >
            {verifyMutation.isPending ? "Restoring…" : "Restore account"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => {
              setServerError(null);
              setStep("request");
            }}
          >
            Use a different email
          </Button>
        </form>
      </AuthCard>
    );
  }

  const { errors } = requestForm.formState;
  return (
    <AuthCard
      title="Restore your account"
      description="Deleted your account by mistake? Self-deleted accounts can be restored within 30 days."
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
        onSubmit={requestForm.handleSubmit((values) => {
          setServerError(null);
          requestMutation.mutate(values);
        })}
      >
        <AuthTextField
          id="restore-email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          registration={requestForm.register("email")}
        />
        <Button
          type="submit"
          className="h-9 w-full"
          disabled={requestMutation.isPending}
        >
          {requestMutation.isPending ? "Sending code…" : "Send restore code"}
        </Button>
      </form>
    </AuthCard>
  );
}
