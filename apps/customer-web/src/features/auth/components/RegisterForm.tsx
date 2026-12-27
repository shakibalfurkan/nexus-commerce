"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { registrationSchema, type RegistrationInput } from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { registerAction } from "../actions";
import { isActionError, unwrapResult } from "@/lib/actionError";
import { AuthCard } from "./AuthCard";
import { AuthCheckboxField, AuthTextField } from "./AuthField";
import { useState } from "react";

export function RegisterForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegistrationInput>({
    resolver: zodResolver(registrationSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      confirmPassword: "",
      acceptTerms: false,
      marketingOptIn: false,
    },
  });

  const mutation = useMutation({
    mutationFn: async (values: RegistrationInput) =>
      unwrapResult(await registerAction(values)),
    onSuccess: () => {
      queryClient.clear();
      toast.success(
        "Account created. Check your email for the verification code.",
      );
      router.replace("/verify-email?welcome=1");
      router.refresh();
    },
    onError: (error) => {
      if (!isActionError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError(message);
        toast.error(message);
        return;
      }

      const fields = [
        "name",
        "email",
        "password",
        "confirmPassword",
        "acceptTerms",
        "marketingOptIn",
      ] as const;
      for (const field of fields) {
        const message = error.fieldErrors[field];
        if (message) setError(field, { type: "server", message });
      }

      setServerError(error.message);
      toast.error(error.message);
    },
  });

  return (
    <AuthCard
      title="Create your account"
      description="One account for shopping and selling on Nexus."
      footer={
        <>
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </>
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
          id="register-name"
          label="Name"
          autoComplete="name"
          placeholder="Your full name"
          error={errors.name?.message}
          registration={register("name")}
        />
        <AuthTextField
          id="register-email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          registration={register("email")}
        />
        <AuthTextField
          id="register-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          description="At least 8 characters with upper, lower, number and symbol."
          error={errors.password?.message}
          registration={register("password")}
        />
        <AuthTextField
          id="register-confirm-password"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          registration={register("confirmPassword")}
        />
        <AuthCheckboxField
          id="register-accept-terms"
          label={
            <>
              I agree to the{" "}
              <span className="font-medium text-foreground">
                Terms and Conditions
              </span>
            </>
          }
          error={errors.acceptTerms?.message}
          registration={register("acceptTerms")}
        />
        <AuthCheckboxField
          id="register-marketing"
          label="Send me occasional offers and product updates (optional)"
          error={errors.marketingOptIn?.message}
          registration={register("marketingOptIn")}
        />
        <Button
          type="submit"
          className="h-9 w-full"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthCard>
  );
}
