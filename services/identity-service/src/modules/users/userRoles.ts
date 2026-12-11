import { UserRoles } from "../../generated/prisma/enums.js";

/**
 * Roles that hold administrative privileges. Defined once so auth, the admin
 * surface, customer self-service, and DTO mapping can never disagree.
 */
export const ADMIN_ROLES: readonly UserRoles[] = [
  UserRoles.ADMIN,
  UserRoles.SUPER_ADMIN,
];

export function isAdminRole(role: UserRoles): boolean {
  return ADMIN_ROLES.includes(role);
}
