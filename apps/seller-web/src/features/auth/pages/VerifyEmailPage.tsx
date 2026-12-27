import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { verifyEmailSchema, type VerifyEmailInput } from "@nexus/contracts";
import { isAuthApiError, useAuthSession } from "@nexus/auth-client";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { queryClient } from "@/lib/queryClient";
import { authClient } from "../authClient";
import { CURRENT_USER_QUERY_KEY } from "../useCurrentUser";
import type { VerifyEmailSearch } from "../schemas";
import { AuthCard } from "@nexus/web-shared/components/AuthCard";
import {
  AppTextField,
  FormErrorAlert,
  SubmitButton,
} from "@nexus/web-shared/components/FormControls";

export function VerifyEmailPage({ search }: { search: VerifyEmailSearch }) {
  const navigate = useNavigate();
  const user = useAuthSession(authClient, (state) => state.user);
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
    mutationFn: (values: VerifyEmailInput) =>
      authClient.verifyEmail(values.otp),
    onSuccess: (updated) => {
      queryClient.setQueryData(CURRENT_USER_QUERY_KEY, updated);
      toast.success("Email verified.");
      navigate({ to: "/", replace: true });
    },
    onError: (error) => {
      if (!isAuthApiError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError(message);
        toast.error(message);
        return;
      }
      if (error.fieldErrors.otp) {
        setError("otp", { type: "server", message: error.fieldErrors.otp });
      }
      if (error.status === 401) {
        toast.error("Your session expired. Please sign in again.");
        return;
      }
      setServerError(error.message);
      toast.error(error.message);
    },
  });

  const resendMutation = useMutation({
    mutationFn: () => authClient.resendEmail(),
    onSuccess: () => {
      toast.success("A new verification code is on its way.");
    },
    onError: (error) => {
      toast.error(
        isAuthApiError(error)
          ? error.message
          : "Could not resend the code. Please try again.",
      );
    },
  });

  if (!user) return null;

  return (
    <AuthCard
      title="Verify your email"
      description={`Enter the 6-digit code we sent to ${user.email}.`}
      footer={
        <Link
          to="/"
          className="underline-offset-4 hover:text-foreground hover:underline"
        >
          Skip for now
        </Link>
      }
    >
      {search.welcome === "1" ? (
        <Alert variant="success">
          Account created. We sent a 6-digit verification code to your email.
        </Alert>
      ) : null}
      {user.emailVerifiedAt ? (
        <div className="space-y-4">
          <Alert variant="success">Your email address is verified.</Alert>
          <Link
            to="/"
            className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground"
          >
            Go to dashboard
          </Link>
        </div>
      ) : (
        <>
          <FormErrorAlert message={serverError} />
          <form
            className="space-y-4"
            noValidate
            onSubmit={handleSubmit((values) => {
              setServerError(null);
              verifyMutation.mutate(values);
            })}
          >
            <AppTextField
              id="seller-verify-otp"
              label="Verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              maxLength={6}
              description="The code expires after a short time. You can request a new one."
              error={errors.otp?.message}
              registration={register("otp")}
            />
            <SubmitButton
              pending={verifyMutation.isPending}
              label="Verify email"
              pendingLabel="Verifying…"
            />
          </form>
          <Button
            type="button"
            variant="outline"
            className="h-9 w-full"
            disabled={resendMutation.isPending}
            onClick={() => resendMutation.mutate()}
          >
            {resendMutation.isPending ? "Sending…" : "Resend code"}
          </Button>
        </>
      )}
    </AuthCard>
  );
}
