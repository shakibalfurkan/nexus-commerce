import { useState } from "react";
import { Link } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  forgotPasswordSchema,
  type ForgotPasswordInput,
} from "@nexus/contracts";
import { isAuthApiError } from "@nexus/auth-client";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { AuthCard, AuthShell } from "../components/AuthLayout";
import {
  AppTextField,
  FormErrorAlert,
  SubmitButton,
} from "../components/FormControls";
import { useAuth } from "../AppProviders";

export function ForgotPasswordPage() {
  const { auth } = useAuth();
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
    mutationFn: (values: ForgotPasswordInput) =>
      auth.forgotPassword(values.email),
    onSuccess: () => {
      setSubmitted(true);
      toast.success("If an account exists, a reset link is on its way.");
    },
    onError: (error) => {
      if (!isAuthApiError(error)) {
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
      <AuthShell>
        <AuthCard
          title="Check your email"
          description="Password reset instructions"
          footer={
            <Link
              to="/login"
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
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
          <Link
            to="/login"
            className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground"
          >
            Return to sign in
          </Link>
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard
        title="Forgot password?"
        description="Enter your email and we will send you a reset link if an account exists."
        footer={
          <Link
            to="/login"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            Back to sign in
          </Link>
        }
      >
        <FormErrorAlert message={serverError} />
        <form
          className="space-y-4"
          noValidate
          onSubmit={handleSubmit((values) => {
            setServerError(null);
            mutation.mutate(values);
          })}
        >
          <AppTextField
            id="seller-forgot-email"
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            error={errors.email?.message}
            registration={register("email")}
          />
          <SubmitButton
            pending={mutation.isPending}
            label="Send reset link"
            pendingLabel="Sending…"
          />
        </form>
      </AuthCard>
    </AuthShell>
  );
}
