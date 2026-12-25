import { Navigate, Route, Routes } from "react-router";
import {
  RequireRole,
  hasAllowedRole,
  useAuthSession,
} from "@nexus/auth-client";
import { ADMIN_ROLES, USER_ROLES } from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { AuthCard, AuthShell, DashboardSkeleton } from "./auth/components/AuthLayout";
import { AppProviders, useAuth } from "./auth/AppProviders";
import { AdminLoginPage } from "./auth/pages/AdminLoginPage";
import { AcceptInvitePage } from "./auth/pages/AcceptInvitePage";
import { ForgotPasswordPage } from "./auth/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./auth/pages/ResetPasswordPage";
import { RestorePage } from "./auth/pages/RestorePage";
import { VerifyEmailPage } from "./auth/pages/VerifyEmailPage";
import { AdminDashboardPage } from "./pages/DashboardPage";
import { InvitesPage } from "./pages/InvitesPage";
import { Link } from "react-router";

function AdminDenied() {
  return (
    <AuthShell>
      <AuthCard
        title="Admin access required"
        description="This account cannot access the admin dashboard."
      >
        <Alert variant="warning">
          We signed this browser session out of the admin dashboard. Admin
          accounts are created by invite only.
        </Alert>
        <Link to="/login" className={buttonVariants({ className: "w-full" })}>
          Go to admin sign in
        </Link>
      </AuthCard>
    </AuthShell>
  );
}

function AdminGuard({ children }: { children: React.ReactNode }) {
  const { auth } = useAuth();
  const status = useAuthSession(auth, (state) => state.status);

  if (status === "loading") {
    return <DashboardSkeleton />;
  }

  return (
    <RequireRole
      auth={auth}
      allowedRoles={ADMIN_ROLES}
      loadingFallback={<DashboardSkeleton />}
      deniedFallback={() => <AdminDenied />}
      errorFallback={(error, retry) => (
        <AuthShell>
          <AuthCard
            title="We could not verify your session"
            description="Check your connection and try again."
          >
            <Alert variant="destructive">{error.message}</Alert>
            <button
              type="button"
              className={buttonVariants({ className: "w-full" })}
              onClick={retry}
            >
              Try again
            </button>
          </AuthCard>
        </AuthShell>
      )}
    >
      {children}
    </RequireRole>
  );
}

function AdminVerifyRoute() {
  const { auth } = useAuth();
  const user = useAuthSession(auth, (state) => state.user);
  if (!user) return <Navigate to="/login" replace />;
  if (!hasAllowedRole(user.role, [USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN])) {
    return <Navigate to="/" replace />;
  }
  return <VerifyEmailPage />;
}

export function App() {
  return (
    <AppProviders>
      <Routes>
        <Route path="/login" element={<AdminLoginPage />} />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/restore" element={<RestorePage />} />
        <Route
          path="/verify-email"
          element={
            <AdminGuard>
              <AdminVerifyRoute />
            </AdminGuard>
          }
        />
        <Route
          path="/invites"
          element={
            <AdminGuard>
              <InvitesPage />
            </AdminGuard>
          }
        />
        <Route
          path="/"
          element={
            <AdminGuard>
              <AdminDashboardPage />
            </AdminGuard>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppProviders>
  );
}
