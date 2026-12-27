"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  forgotPasswordSchema,
  type ForgotPasswordInput,
} from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { forgotPasswordAction } from "../actions";
import { isActionError, unwrapResult } from "@/lib/actionError";
import { AuthCard } from "./AuthCard";
import { AuthTextField } from "./AuthField";

export function ForgotPasswordForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const mutation = useMutation({
    mutationFn: async (values: ForgotPasswordInput) =>
      unwrapResult(await forgotPasswordAction(values)),
    onSuccess: () => {
      setSubmitted(true);
      toast.success("If an account exists, a reset link is on its way.");
    },
    onError: (error) => {
      if (!isActionError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError(message);
        toast.error(message);
        return;
      }
      if (error.fieldErrors.email) {
        setError("email", { type: "server", message: error.fieldErrors.email });
      }
      setServerError(error.message);
      toast.error(error.message);
    },
  });

  if (submitted) {
    return (
      <AuthCard
        title="Check your email"
        description="Password reset instructions"
        footer={
          <Link href="/login" className="underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        }
      >
        <Alert variant="success">
          If an account with that email exists, we sent a password reset link.
          The link is valid for a short time.
        </Alert>
        <Button
          type="button"
          variant="outline"
          className="h-9 w-full"
          onClick={() => setSubmitted(false)}
        >
          Send another link
        </Button>
        <Button
          type="button"
          className="h-9 w-full"
          onClick={() => router.push("/login")}
        >
          Return to sign in
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Forgot password?"
      description="Enter your email and we will send you a reset link if an account exists."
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
        <AuthTextField
          id="forgot-email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          registration={register("email")}
        />
        <Button
          type="submit"
          className="h-9 w-full"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Sending…" : "Send reset link"}
        </Button>
      </form>
    </AuthCard>
  );
}
