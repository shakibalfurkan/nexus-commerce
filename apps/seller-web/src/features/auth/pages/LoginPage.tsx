import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ERROR_CODES,
  loginSchema,
  safeNextPath,
  type LoginInput,
} from "@nexus/contracts";
import { isAuthApiError, useAuthSession } from "@nexus/auth-client";
import { Alert } from "@nexus/ui/components/alert";
import { env } from "../../../../env";
import { queryClient } from "@/lib/queryClient";
import { authClient } from "../authClient";
import type { LoginSearch } from "../schemas";
import {
  AuthCard,
  AuthFormSkeleton,
} from "@nexus/web-shared/components/AuthCard";
import {
  AppTextField,
  SubmitButton,
} from "@nexus/web-shared/components/FormControls";

interface LoginErrorState {
  message: string;
  code?: string;
  email?: string;
}

/** Splits a safe internal path (pathname + query + hash) for typed navigation. */
function parseInternalPath(path: string) {
  const url = new URL(path, "https://nexus.invalid");
  return {
    to: url.pathname,
    search: Object.fromEntries(url.searchParams),
    hash: url.hash ? url.hash.slice(1) : undefined,
  };
}

export function LoginPage({ search }: { search: LoginSearch }) {
  const navigate = useNavigate();
  const location = useLocation();
  const status = useAuthSession(authClient, (state) => state.status);
  const [serverError, setServerError] = useState<LoginErrorState | null>(null);

  const nextPath = safeNextPath(location.state?.from, "/");
  const customerAppUrl = env.VITE_CUSTOMER_APP_URL.replace(/\/+$/, "");
  const becomeSellerBanner = search.from === "become-seller";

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
    mutationFn: (values: LoginInput) => authClient.login(values),
    onSuccess: () => {
      queryClient.clear();
      toast.success("Signed in.");
      navigate({ ...parseInternalPath(nextPath), replace: true });
    },
    onError: (error) => {
      if (!isAuthApiError(error)) {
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

      let message = error.message;
      if (error.code === ERROR_CODES.ACCOUNT_DELETED) {
        message =
          "This account was deleted. You can restore it within 30 days of deletion.";
      } else if (error.code === ERROR_CODES.ACCOUNT_SUSPENDED) {
        message = "This account has been suspended. Please contact support.";
      } else if (error.code === ERROR_CODES.NO_SELLER_ROLE) {
        message =
          "This account does not have seller access. Become a seller from your customer account first.";
      }

      setServerError({
        message,
        ...(error.code ? { code: error.code } : {}),
        email: getValues("email"),
      });
      toast.error(message);
    },
  });

  const guestRedirectArmedRef = useRef(false);
  useEffect(() => {
    if (status !== "authenticated") {
      guestRedirectArmedRef.current = false;
      return;
    }
    // Let mutation.onSuccess run its single navigate(nextPath) call when this
    // render was triggered by submitting the login form.
    if (mutation.isPending || mutation.isSuccess) {
      return;
    }
    if (guestRedirectArmedRef.current) return;
    guestRedirectArmedRef.current = true;
    void navigate({ ...parseInternalPath(nextPath), replace: true });
  }, [mutation.isPending, mutation.isSuccess, navigate, nextPath, status]);

  if (status === "loading") {
    return <AuthFormSkeleton />;
  }

  if (status === "authenticated") {
    // The effect above performs the single redirect when the session flips
    // while this page is mounted; the skeleton also covers the submit race
    // so mutation.onSuccess runs its own navigate(nextPath) exactly once.
    return <AuthFormSkeleton />;
  }

  return (
    <>
      <AuthCard
        title="Seller sign in"
        description="Sign in to your Nexus seller dashboard."
        footer={
          <>
            New seller?{" "}
            <Link
              to="/register"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Create a seller account
            </Link>
          </>
        }
      >
        {becomeSellerBanner ? (
          <Alert variant="success">
            Your seller account is ready. Sign in to continue.
          </Alert>
        ) : null}
        {search.logout === "success" ? (
          <Alert variant="default">You have been signed out.</Alert>
        ) : null}
        {search.reset === "success" ? (
          <Alert variant="success">
            Password reset successfully. Sign in with your new password.
          </Alert>
        ) : null}
        {search.restored === "success" ? (
          <Alert variant="success">
            Your account has been restored. You can sign in again.
          </Alert>
        ) : null}
        {serverError ? (
          <Alert variant="destructive">
            <div className="space-y-2">
              <p>{serverError.message}</p>
              {serverError.code === ERROR_CODES.ACCOUNT_DELETED ? (
                <Link
                  to="/restore"
                  search={{ email: serverError.email ?? "" }}
                  className="inline-flex font-medium underline underline-offset-4"
                >
                  Restore your account
                </Link>
              ) : null}
              {serverError.code === ERROR_CODES.NO_SELLER_ROLE ? (
                <a
                  href={`${customerAppUrl}/become-seller`}
                  className="inline-flex font-medium underline underline-offset-4"
                >
                  Become a seller
                </a>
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
          <AppTextField
            id="seller-login-email"
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            error={errors.email?.message}
            registration={register("email")}
          />
          <AppTextField
            id="seller-login-password"
            label="Password"
            type="password"
            autoComplete="current-password"
            error={errors.password?.message}
            registration={register("password")}
          />
          <div className="flex justify-end">
            <Link
              to="/forgot-password"
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <SubmitButton
            pending={mutation.isPending}
            label="Sign in"
            pendingLabel="Signing in…"
          />
        </form>
        <p className="text-center text-sm text-muted-foreground">
          Can&apos;t sign in?{" "}
          <Link
            to="/restore"
            className="font-medium text-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Restore a deleted account
          </Link>
        </p>
      </AuthCard>
      <p className="text-center text-xs text-muted-foreground">
        <a
          href={customerAppUrl}
          className="underline-offset-4 hover:text-foreground hover:underline"
        >
          Visit the customer storefront
        </a>
      </p>
    </>
  );
}
