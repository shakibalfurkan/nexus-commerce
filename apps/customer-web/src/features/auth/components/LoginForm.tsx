"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ERROR_CODES, loginSchema, type LoginInput } from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { loginAction } from "../actions";
import { isActionError, unwrapResult } from "@/lib/actionError";
import { AuthCard } from "./AuthCard";
import { AuthTextField } from "./AuthField";

interface LoginErrorState {
  message: string;
  code?: string;
  email?: string;
}

function friendlyLoginMessage(
  code: string | undefined,
  fallback: string,
): string {
  switch (code) {
    case ERROR_CODES.ACCOUNT_DELETED:
      return "This account was deleted. You can restore it within 30 days of deletion.";
    case ERROR_CODES.ACCOUNT_SUSPENDED:
      return "This account has been suspended. Please contact support.";
    case ERROR_CODES.NO_CUSTOMER_PROFILE:
      return "No customer account exists for this email address.";
    default:
      return fallback;
  }
}

export function LoginForm({
  nextPath,
  banners,
}: {
  nextPath: string;
  banners?: {
    reset?: boolean;
    restored?: boolean;
    logout?: boolean;
    deleted?: boolean;
  };
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<LoginErrorState | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    getValues,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const mutation = useMutation({
    mutationFn: async (values: LoginInput) =>
      unwrapResult(await loginAction(values)),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Signed in successfully.");
      router.replace(nextPath);
      router.refresh();
    },
    onError: (error) => {
      if (!isActionError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError({ message });
        toast.error(message);
        return;
      }

      if (error.fieldErrors.email) {
        setError("email", { type: "server", message: error.fieldErrors.email });
      }
      if (error.fieldErrors.password) {
        setError("password", {
          type: "server",
          message: error.fieldErrors.password,
        });
      }

      const message = friendlyLoginMessage(error.code, error.message);
      setServerError({
        message,
        ...(error.code ? { code: error.code } : {}),
        email: getValues("email"),
      });
      toast.error(message);
    },
  });

  return (
    <AuthCard
      title="Sign in"
      description="Welcome back. Sign in to continue shopping."
      footer={
        <>
          New to Nexus?{" "}
          <Link
            href="/register"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      {banners?.reset ? (
        <Alert variant="success">
          Password reset successfully. Sign in with your new password.
        </Alert>
      ) : null}
      {banners?.restored ? (
        <Alert variant="success">
          Your account has been restored. You can sign in again.
        </Alert>
      ) : null}
      {banners?.deleted ? (
        <Alert variant="warning">
          Your account was deleted. If you change your mind, you can restore it
          within 30 days.
        </Alert>
      ) : null}
      {banners?.logout ? (
        <Alert variant="default">You have been signed out.</Alert>
      ) : null}
      {serverError ? (
        <Alert variant="destructive">
          <div className="space-y-2">
            <p>{serverError.message}</p>
            {serverError.code === ERROR_CODES.ACCOUNT_DELETED ? (
              <Link
                href={`/restore?email=${encodeURIComponent(serverError.email ?? "")}`}
                className="inline-flex font-medium underline underline-offset-4"
              >
                Restore your account
              </Link>
            ) : null}
          </div>
        </Alert>
      ) : null}

      <form
        className="space-y-4"
        noValidate
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <AuthTextField
          id="login-email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          registration={register("email")}
        />
        <AuthTextField
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          registration={register("password")}
        />
        <div className="flex justify-end">
          <Link
            href="/forgot-password"
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <Button
          type="submit"
          className="h-9 w-full"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        Can&apos;t sign in?{" "}
        <Link
          href="/restore"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Restore a deleted account
        </Link>
      </p>
    </AuthCard>
  );
}
