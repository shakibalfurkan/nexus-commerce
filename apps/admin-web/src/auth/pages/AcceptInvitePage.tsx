import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ERROR_CODES,
  adminInviteAcceptSchema,
  type AdminInviteAcceptInput,
} from "@nexus/contracts";
import { isAuthApiError } from "@nexus/auth-client";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { Skeleton } from "@nexus/ui/components/skeleton";
import { AuthCard, AuthShell } from "../components/AuthLayout";
import {
  AppTextField,
  FormErrorAlert,
  SubmitButton,
} from "../components/FormControls";
import { useAuth } from "../AppProviders";

type GoneReason = "INVITE_EXPIRED" | "INVITE_CONSUMED" | "INVITE_INVALID";

function InvalidInviteCard({ kind }: { kind: "missing" | "invalid" | "consumed" | GoneReason }) {
  const consumed = kind === "consumed" || kind === "INVITE_CONSUMED";
  const expired = kind === "INVITE_EXPIRED";
  const title = consumed
    ? "Invite already used"
    : expired
      ? "Invite expired"
      : "Invalid invite";
  const description = consumed
    ? "This admin invite has already been accepted."
    : expired
      ? "This admin invite has expired."
      : "This admin invite link is invalid or has expired.";

  return (
    <AuthCard
      title={title}
      description={description}
      footer={
        <Link
          to="/login"
          className="underline-offset-4 hover:text-foreground hover:underline"
        >
          Back to admin sign in
        </Link>
      }
    >
      <Alert variant="destructive">
        {expired
          ? "Admin invites expire after 24 hours. Ask a super admin to send a new invite."
          : consumed
            ? "Each invite can be used once. Ask a super admin if you still need access."
            : "Check that you opened the complete link from your invite email, or ask a super admin for a new invite."}
      </Alert>
      <Link to="/login" className={buttonVariants({ className: "w-full" })}>
        Go to admin sign in
      </Link>
    </AuthCard>
  );
}

export function AcceptInvitePage() {
  const { auth, queryClient } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [goneReason, setGoneReason] = useState<GoneReason | null>(null);

  const validation = useQuery({
    queryKey: ["admin", "invite", token],
    queryFn: () => auth.validateInvite(token),
    enabled: token.length > 0,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<AdminInviteAcceptInput>({
    resolver: zodResolver(adminInviteAcceptSchema),
    defaultValues: { name: "", password: "", confirmPassword: "" },
  });

  const acceptMutation = useMutation({
    mutationFn: (values: AdminInviteAcceptInput) =>
      auth.acceptInvite(token, values),
    onSuccess: (accepted) => {
      queryClient.clear();
      toast.success(`Admin account created for ${accepted.email}. Please sign in.`);
      navigate("/login?invited=success", { replace: true });
    },
    onError: (error) => {
      if (!isAuthApiError(error)) {
        const message = "Something went wrong. Please try again.";
        setAcceptError(message);
        toast.error(message);
        return;
      }
      if (
        error.code === ERROR_CODES.INVITE_EXPIRED ||
        error.code === ERROR_CODES.INVITE_CONSUMED ||
        error.code === ERROR_CODES.INVITE_INVALID
      ) {
        setGoneReason(error.code);
        toast.error(error.message);
        void queryClient.invalidateQueries({
          queryKey: ["admin", "invite", token],
        });
        return;
      }
      if (error.fieldErrors.name) {
        setError("name", { type: "server", message: error.fieldErrors.name });
      }
      if (error.fieldErrors.password) {
        setError("password", {
          type: "server",
          message: error.fieldErrors.password,
        });
      }
      if (error.fieldErrors.confirmPassword) {
        setError("confirmPassword", {
          type: "server",
          message: error.fieldErrors.confirmPassword,
        });
      }
      if (error.fieldErrors.email) {
        setAcceptError(
          "An account with this email address already exists. Ask a super admin to review your invite.",
        );
        toast.error(error.fieldErrors.email);
        return;
      }
      setAcceptError(error.message);
      toast.error(error.message);
    },
  });

  if (!token) {
    return (
      <AuthShell>
        <InvalidInviteCard kind="missing" />
      </AuthShell>
    );
  }

  if (goneReason) {
    return (
      <AuthShell>
        <InvalidInviteCard kind={goneReason} />
      </AuthShell>
    );
  }

  if (validation.isPending) {
    return (
      <AuthShell>
        <AuthCard
          title="Validating your invite"
          description="Checking your admin invite link."
        >
          <div className="space-y-4">
            <Skeleton className="h-12 w-full" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-8 w-full" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-full" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-8 w-full" />
            </div>
            <Skeleton className="h-9 w-full" />
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  if (validation.isError) {
    const message = isAuthApiError(validation.error)
      ? validation.error.message
      : "We could not validate this invite right now.";
    return (
      <AuthShell>
        <AuthCard
          title="Could not validate invite"
          description="Check your connection and try again."
          footer={
            <Link
              to="/login"
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to admin sign in
            </Link>
          }
        >
          <Alert variant="destructive">{message}</Alert>
          <button
            type="button"
            className={buttonVariants({ className: "w-full" })}
            onClick={() => void validation.refetch()}
          >
            Try again
          </button>
        </AuthCard>
      </AuthShell>
    );
  }

  if (validation.data && !validation.data.valid) {
    return (
      <AuthShell>
        <InvalidInviteCard
          kind={validation.data.status === "CONSUMED" ? "consumed" : "invalid"}
        />
      </AuthShell>
    );
  }

  const invite = validation.data;
  if (!invite || !invite.valid) {
    return (
      <AuthShell>
        <InvalidInviteCard kind="invalid" />
      </AuthShell>
    );
  }

  const expiresAt = new Date(invite.expiresAt).toLocaleString();

  return (
    <AuthShell>
      <AuthCard
        title="Accept admin invite"
        description="Set up your Nexus admin account. You will sign in with your password afterwards."
        footer={
          <Link
            to="/login"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            Back to admin sign in
          </Link>
        }
      >
        <Alert variant="default">
          Invite for <span className="font-medium">{invite.email}</span>. Expires{" "}
          {expiresAt}.
        </Alert>
        <FormErrorAlert message={acceptError} />
        <form
          className="space-y-4"
          noValidate
          onSubmit={handleSubmit((values) => {
            setAcceptError(null);
            acceptMutation.mutate(values);
          })}
        >
          <AppTextField
            id="admin-invite-name"
            label="Name"
            autoComplete="name"
            placeholder="Your full name"
            error={errors.name?.message}
            registration={register("name")}
          />
          <AppTextField
            id="admin-invite-password"
            label="Password"
            type="password"
            autoComplete="new-password"
            description="At least 8 characters with upper, lower, number and symbol."
            error={errors.password?.message}
            registration={register("password")}
          />
          <AppTextField
            id="admin-invite-confirm-password"
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            error={errors.confirmPassword?.message}
            registration={register("confirmPassword")}
          />
          <SubmitButton
            pending={acceptMutation.isPending}
            label="Create admin account"
            pendingLabel="Creating admin account…"
          />
        </form>
      </AuthCard>
    </AuthShell>
  );
}
