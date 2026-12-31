import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { registrationSchema, type RegistrationInput } from "@nexus/contracts";
import { isAuthApiError, useAuthSession } from "@nexus/auth-client";
import { queryClient } from "@/lib/queryClient";
import { authClient } from "../authClient";
import {
  AuthCard,
  AuthFormSkeleton,
} from "@nexus/web-shared/components/AuthCard";
import {
  AppCheckboxField,
  AppTextField,
  FormErrorAlert,
  SubmitButton,
} from "@nexus/web-shared/components/FormControls";

export function RegisterPage() {
  const navigate = useNavigate();
  const status = useAuthSession(authClient, (state) => state.status);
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
    mutationFn: (values: RegistrationInput) => authClient.register(values),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Seller account created. Check your email for the code.");
      navigate({
        to: "/verify-email",
        search: { welcome: 1 },
        replace: true,
      });
    },
    onError: (error) => {
      if (!isAuthApiError(error)) {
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

  const guestRedirectArmedRef = useRef(false);
  useEffect(() => {
    if (status !== "authenticated") {
      guestRedirectArmedRef.current = false;
      return;
    }
    // Let mutation.onSuccess navigate to /verify-email?welcome=1 when this
    // render was triggered by submitting the registration form.
    if (mutation.isPending || mutation.isSuccess) {
      return;
    }
    if (guestRedirectArmedRef.current) return;
    guestRedirectArmedRef.current = true;
    void navigate({ to: "/", replace: true });
  }, [mutation.isPending, mutation.isSuccess, navigate, status]);

  if (status === "loading") {
    return <AuthFormSkeleton />;
  }

  if (status === "authenticated") {
    // The effect above performs the single redirect when the session flips
    // while this page is mounted; the skeleton also covers the submit race
    // so mutation.onSuccess runs its own navigate exactly once.
    return <AuthFormSkeleton />;
  }

  return (
    <AuthCard
      title="Create a seller account"
      description="Set up your seller dashboard access. You can start selling right away after verifying your email."
      footer={
        <>
          Already have a seller account?{" "}
          <Link
            to="/login"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </>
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
          id="seller-register-name"
          label="Name"
          autoComplete="name"
          placeholder="Your full name"
          error={errors.name?.message}
          registration={register("name")}
        />
        <AppTextField
          id="seller-register-email"
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          registration={register("email")}
        />
        <AppTextField
          id="seller-register-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          description="At least 8 characters with upper, lower, number and symbol."
          error={errors.password?.message}
          registration={register("password")}
        />
        <AppTextField
          id="seller-register-confirm-password"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          registration={register("confirmPassword")}
        />
        <AppCheckboxField
          id="seller-register-terms"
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
        <AppCheckboxField
          id="seller-register-marketing"
          label="Send me occasional offers and product updates (optional)"
          error={errors.marketingOptIn?.message}
          registration={register("marketingOptIn")}
        />
        <SubmitButton
          pending={mutation.isPending}
          label="Create seller account"
          pendingLabel="Creating account…"
        />
      </form>
    </AuthCard>
  );
}
