import { ForbiddenError } from "@nexus/errors";
import { prisma } from "../../lib/prisma.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import { AuthService } from "../auth/auth.service.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import type {
  IAuthResult,
  ICredentialLoginInput,
  IRequestContext,
} from "../auth/auth.interface.js";
import { isAdminRole } from "../users/userRoles.js";
import {
  CLIENT_SURFACE,
  type TClientSurface,
} from "../../config/clientSurfaces.js";

/**
 * Admin-app login. Admin account creation (invite lifecycle) lives in
 * `modules/adminInvite`.
 */

const ADMIN_SURFACE: TClientSurface = CLIENT_SURFACE.ADMIN;

/**
 * Admin login is a separate surface with its own (stricter) rate limit at the
 * route level. The account must hold an admin role — a dual-role
 * customer/seller account can never reach the admin dashboard. Denials are
 * audited and return a generic 403 (no role information leaked).
 */
async function adminLogin(
  payload: ICredentialLoginInput,
  context: IRequestContext,
): Promise<IAuthResult> {
  await AuthService.assertClientSurface(ADMIN_SURFACE, context);

  const credential = await AuthService.verifyCredentials(
    payload.email,
    payload.password,
  );

  if (!credential.role.some(isAdminRole)) {
    await writeAuditLog(prisma, {
      actorId: credential.id,
      action: "ADMIN_LOGIN_DENIED_NO_ROLE",
      targetId: credential.id,
      targetType: "Credential",
      oldValues: { roles: credential.role },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    throw new ForbiddenError("Access denied");
  }

  // One active role per session: a super admin keeps the higher privilege so
  // the SUPER_ADMIN-only invite guard can never be bypassed by an admin-web
  // login that silently downgraded the session.
  const activeRole = credential.role.includes(UserRoles.SUPER_ADMIN)
    ? UserRoles.SUPER_ADMIN
    : UserRoles.ADMIN;

  return AuthService.completeLogin(credential, activeRole, ADMIN_SURFACE);
}

export const AdminService = {
  adminLogin,
};
