import { useState } from "react";
import { Link } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  adminInviteCreateSchema,
  type AdminInviteCreateInput,
  type CreatedInvite,
} from "@nexus/contracts";
import { hasAllowedRole, isAuthApiError, useAuthSession } from "@nexus/auth-client";
import { Alert } from "@nexus/ui/components/alert";
import { Badge } from "@nexus/ui/components/badge";
import { buttonVariants } from "@nexus/ui/components/button";
import { USER_ROLES } from "@nexus/contracts";
import { AuthCard, AuthShell } from "../auth/components/AuthLayout";
import {
  AppTextField,
  FormErrorAlert,
  SubmitButton,
} from "../auth/components/FormControls";
import { useAuth } from "../auth/AppProviders";

export function InvitesPage() {
  const { auth } = useAuth();
  const user = useAuthSession(auth, (state) => state.user);
  const [serverError, setServerError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedInvite | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<AdminInviteCreateInput>({
    resolver: zodResolver(adminInviteCreateSchema),
    defaultValues: { email: "" },
  });

  const mutation = useMutation({
    mutationFn: (values: AdminInviteCreateInput) =>
      auth.createInvite(values),
    onSuccess: (invite) => {
      setCreated(invite);
      reset({ email: "" });
      setServerError(null);
      toast.success("Invite created and emailed.");
    },
    onError: (error) => {
      if (!isAuthApiError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError(message);
        toast.error(message);
        return;
      }
      if (error.fieldErrors.email) {
        setError("email", {
          type: "server",
          message: error.fieldErrors.email,
        });
      }
      setServerError(error.message);
      toast.error(error.message);
    },
  });

  if (!user) return null;

  if (!hasAllowedRole(user.role, [USER_ROLES.SUPER_ADMIN])) {
    return (
      <AuthShell>
        <AuthCard
          title="Super admin access required"
          description="Only super administrators can invite new admins."
          footer={
            <Link
              to="/"
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to dashboard
            </Link>
          }
        >
          <Alert variant="warning">
            Your admin session is still active, but this action requires the
            SUPER_ADMIN role. Ask a super admin for help.
          </Alert>
          <Link to="/" className={buttonVariants({ className: "w-full" })}>
            Back to dashboard
          </Link>
        </AuthCard>
      </AuthShell>
    );
  }

  const createdExpiry = created
    ? new Date(created.expiresAt).toLocaleString()
    : null;

  return (
    <AuthShell>
      <AuthCard
        title="Invite an admin"
        description="Send a single-use invite link. It expires after 24 hours."
        footer={
          <Link
            to="/"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            Back to dashboard
          </Link>
        }
      >
        {created && createdExpiry ? (
          <Alert variant="success">
            <div className="space-y-1">
              <p>
                Invite emailed to <span className="font-medium">{created.email}</span>.
              </p>
              <p>Expires {createdExpiry}. Only the email link contains the token.</p>
              <Badge variant="outline">Single-use</Badge>
            </div>
          </Alert>
        ) : null}
        <FormErrorAlert message={serverError} />
        <form
          className="space-y-4"
          noValidate
          onSubmit={handleSubmit((values) => {
            setServerError(null);
            setCreated(null);
            mutation.mutate(values);
          })}
        >
          <AppTextField
            id="admin-invite-create-email"
            label="Invitee email"
            type="email"
            autoComplete="off"
            inputMode="email"
            placeholder="new-admin@example.com"
            description="Re-inviting an email revokes any previous pending invite."
            error={errors.email?.message}
            registration={register("email")}
          />
          <SubmitButton
            pending={mutation.isPending}
            label="Send invite"
            pendingLabel="Sending invite…"
          />
        </form>
      </AuthCard>
    </AuthShell>
  );
}
