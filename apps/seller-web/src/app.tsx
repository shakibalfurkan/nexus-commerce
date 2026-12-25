import { Navigate, Route, Routes } from "react-router";
import { RequireRole, hasAllowedRole, useAuthSession } from "@nexus/auth-client";
import { SELLER_ROLES, USER_ROLES } from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { buttonVariants } from "@nexus/ui/components/button";
import { env } from "../env";
import { AppProviders, useAuth } from "./auth/AppProviders";
import {
  AuthCard,
  AuthShell,
  DashboardSkeleton,
} from "./auth/components/AuthLayout";
import { LoginPage } from "./auth/pages/LoginPage";
import { RegisterPage } from "./auth/pages/RegisterPage";
import { VerifyEmailPage } from "./auth/pages/VerifyEmailPage";
import { ForgotPasswordPage } from "./auth/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./auth/pages/ResetPasswordPage";
import { RestorePage } from "./auth/pages/RestorePage";
import { DashboardPage } from "./pages/DashboardPage";

function SellerDenied({ userName }: { userName: string }) {
  const customerAppUrl = env.VITE_CUSTOMER_APP_URL.replace(/\/+$/, "");
  return (
    <AuthShell>
      <AuthCard
        title="Seller access required"
        description={`${userName}, this account does not have seller access.`}
      >
        <Alert variant="warning">
          We signed this browser session out of the seller dashboard. To sell
          on Nexus, become a seller from your customer account, then sign in
          here once more.
        </Alert>
        <a
          href={`${customerAppUrl}/become-seller`}
          className={buttonVariants({ className: "w-full" })}
        >
          Become a seller
        </a>
        <a
          href={`${customerAppUrl}/login`}
          className={buttonVariants({ variant: "outline", className: "w-full" })}
        >
          Go to customer sign in
        </a>
      </AuthCard>
    </AuthShell>
  );
}

function SellerGuard({ children }: { children: React.ReactNode }) {
  const { auth } = useAuth();
  const status = useAuthSession(auth, (state) => state.status);

  if (status === "loading") {
    return <DashboardSkeleton />;
  }

  return (
    <RequireRole
      auth={auth}
      allowedRoles={SELLER_ROLES}
      loadingFallback={<DashboardSkeleton />}
      deniedFallback={(user) => <SellerDenied userName={user.name} />}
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

function VerifyRoute() {
  const { auth } = useAuth();
  const user = useAuthSession(auth, (state) => state.user);
  if (!user) return <Navigate to="/login" replace />;
  if (!hasAllowedRole(user.role, [USER_ROLES.SELLER])) {
    return <Navigate to="/" replace />;
  }
  return <VerifyEmailPage />;
}

export function App() {
  return (
    <AppProviders>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/restore" element={<RestorePage />} />
        <Route
          path="/verify-email"
          element={
            <SellerGuard>
              <VerifyRoute />
            </SellerGuard>
          }
        />
        <Route
          path="/"
          element={
            <SellerGuard>
              <DashboardPage />
            </SellerGuard>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppProviders>
  );
}
