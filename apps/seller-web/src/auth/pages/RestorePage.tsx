import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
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

export function RestorePage() {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialEmail = searchParams.get("email")?.trim().slice(0, 254) ?? "";
  const [step, setStep] = useState<"request" | "verify">("request");
  const [requestedEmail, setRequestedEmail] = useState(initialEmail);
  const [serverError, setServerError] = useState<string | null>(null);

  const requestForm = useForm<RestoreRequestInput>({
    resolver: zodResolver(restoreRequestSchema),
    defaultValues: { email: initialEmail },
  });
  const verifyForm = useForm<RestoreVerifyInput>({
    resolver: zodResolver(restoreVerifySchema),
    defaultValues: { email: initialEmail, otp: "" },
  });

  const requestMutation = useMutation({
    mutationFn: (values: RestoreRequestInput) =>
      auth.requestRestore(values.email),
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
      if (isAuthApiError(error)) {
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
    mutationFn: (values: RestoreVerifyInput) =>
      auth.verifyRestore(values.email, values.otp),
    onSuccess: () => {
      toast.success("Account restored. Sign in with your password.");
      navigate("/login?restored=success", { replace: true });
    },
    onError: (error) => {
      if (isAuthApiError(error)) {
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
      <AuthShell>
        <AuthCard
          title="Verify your identity"
          description="Enter the 6-digit restore code sent to your email."
          footer={
            <Link
              to="/login"
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to sign in
            </Link>
          }
        >
          <Alert variant="default">
            If <span className="font-medium">{requestedEmail}</span> belongs to
            a self-deleted account within the 30-day restore window, a code is
            on its way.
          </Alert>
          <FormErrorAlert message={serverError} />
          <form
            className="space-y-4"
            noValidate
            onSubmit={verifyForm.handleSubmit((values) => {
              setServerError(null);
              verifyMutation.mutate(values);
            })}
          >
            <input type="hidden" {...verifyForm.register("email")} />
            <AppTextField
              id="seller-restore-otp"
              label="Restore code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              maxLength={6}
              error={errors.otp?.message}
              registration={verifyForm.register("otp")}
            />
            <SubmitButton
              pending={verifyMutation.isPending}
              label="Restore account"
              pendingLabel="Restoring…"
            />
          </form>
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
        </AuthCard>
      </AuthShell>
    );
  }

  const { errors } = requestForm.formState;
  return (
    <AuthShell>
      <AuthCard
        title="Restore your account"
        description="Deleted your account by mistake? Self-deleted accounts can be restored within 30 days."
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
          onSubmit={requestForm.handleSubmit((values) => {
            setServerError(null);
            requestMutation.mutate(values);
          })}
        >
          <AppTextField
            id="seller-restore-email"
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            error={errors.email?.message}
            registration={requestForm.register("email")}
          />
          <SubmitButton
            pending={requestMutation.isPending}
            label="Send restore code"
            pendingLabel="Sending code…"
          />
        </form>
      </AuthCard>
    </AuthShell>
  );
}
