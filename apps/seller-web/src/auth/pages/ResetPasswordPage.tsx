import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  resetPasswordFormSchema,
  type ResetPasswordFormInput,
} from "@nexus/contracts";
import { isAuthApiError } from "@nexus/auth-client";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { AuthCard, AuthShell } from "../components/AuthLayout";
import {
  AppTextField,
  FormErrorAlert,
  SubmitButton,
} from "../components/FormControls";
import { useAuth } from "../AppProviders";

export function ResetPasswordPage() {
  const { auth, queryClient } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("resetToken")?.trim() ?? "";

  if (!token) {
    return (
      <AuthShell>
        <AuthCard
          title="Invalid reset link"
          description="This password reset link is incomplete."
        >
          <Alert variant="destructive">
            The reset link is missing its token. Request a new one to continue.
          </Alert>
          <Link to="/forgot-password" className={buttonVariants({ className: "w-full" })}>
            Request a new link
          </Link>
          <Link
            to="/login"
            className={buttonVariants({ variant: "outline", className: "w-full" })}
          >
            Back to sign in
          </Link>
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <ResetPasswordForm
      resetToken={token}
      onSubmit={async (values) => {
        await auth.resetPassword({
          resetToken: values.resetToken,
          newPassword: values.newPassword,
          confirmPassword: values.confirmPassword,
        });
        queryClient.clear();
      }}
      onSuccess={() => {
        toast.success("Password reset. Sign in with your new password.");
        navigate("/login?reset=success", { replace: true });
      }}
    />
  );
}

function ResetPasswordForm({
  resetToken,
  onSubmit,
  onSuccess,
}: {
  resetToken: string;
  onSubmit: (values: ResetPasswordFormInput) => Promise<void>;
  onSuccess: () => void;
}) {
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
    mutationFn: onSubmit,
    onSuccess,
    onError: (error) => {
      if (!isAuthApiError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError(message);
        toast.error(message);
        return;
      }
      for (const field of [
        "resetToken",
        "newPassword",
        "confirmPassword",
      ] as const) {
        const message = error.fieldErrors[field];
        if (message) setError(field, { type: "server", message });
      }
      setServerError(error.message);
      toast.error(error.message);
    },
  });

  return (
    <AuthShell>
      <AuthCard
        title="Reset your password"
        description="Choose a new password. This signs out every other session."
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
          <input type="hidden" {...register("resetToken")} />
          <AppTextField
            id="seller-reset-new-password"
            label="New password"
            type="password"
            autoComplete="new-password"
            description="At least 8 characters with upper, lower, number and symbol."
            error={errors.newPassword?.message}
            registration={register("newPassword")}
          />
          <AppTextField
            id="seller-reset-confirm-password"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            error={errors.confirmPassword?.message}
            registration={register("confirmPassword")}
          />
          <SubmitButton
            pending={mutation.isPending}
            label="Reset password"
            pendingLabel="Resetting password…"
          />
        </form>
      </AuthCard>
    </AuthShell>
  );
}
