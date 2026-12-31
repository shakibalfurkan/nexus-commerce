import { useEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import type { UserResponse, UserRole } from "@nexus/contracts";
import { PageLoader } from "@nexus/web-shared/components/PageLoader";
import { SessionErrorCard } from "@nexus/web-shared/components/SessionErrorCard";
import { AuthLayout } from "./layouts/AuthLayout";
import { authClient } from "@/features/auth/authClient";
import { useRoleGuard } from "@/features/auth/guards";

interface RoleGuardProps {
  allowedRoles: readonly UserRole[];
  renderDenied: (user: UserResponse) => ReactNode;
  children: ReactNode;
}

/**
 * Renders `children` for allowed roles and handles the other session
 * outcomes. Signed-out flips while mounted (logout, expired session) are
 * navigated away from a one-shot effect — never a render-time <Navigate>,
 * whose effect refires on every render and loops against the still-mounted
 * guard. `beforeLoad` covers the cold-load redirect; this covers flips.
 */
export function RoleGuard({
  allowedRoles,
  renderDenied,
  children,
}: RoleGuardProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { decision, deniedUser } = useRoleGuard(allowedRoles);
  const redirectArmedRef = useRef(false);
  const decisionKind = decision.kind;
  const from = `${location.pathname}${location.searchStr}`;

  useEffect(() => {
    if (decisionKind !== "redirect-login") {
      redirectArmedRef.current = false;
      return;
    }
    if (redirectArmedRef.current) return;
    redirectArmedRef.current = true;
    void navigate({ to: "/login", state: { from }, replace: true });
  }, [decisionKind, navigate, from]);

  if (deniedUser) {
    return <AuthLayout>{renderDenied(deniedUser)}</AuthLayout>;
  }

  if (decision.kind === "loading" || decision.kind === "denied") {
    return <PageLoader />;
  }

  if (decision.kind === "session-error") {
    return (
      <AuthLayout>
        <SessionErrorCard
          error={decision.error}
          onRetry={() => void authClient.hydrate()}
        />
      </AuthLayout>
    );
  }

  if (decision.kind === "redirect-login") {
    return <PageLoader />;
  }

  return <>{children}</>;
}
