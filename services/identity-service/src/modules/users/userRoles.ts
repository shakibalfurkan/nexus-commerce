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

/**
 * The database check constraint enforces these exact arrays. Keeping the
 * helper here means service-layer validation and tests use the same source of
 * truth as the SQL rule.
 */
export function isValidRoleCombination(roles: readonly UserRoles[]): boolean {
  const joined = roles.join(",");
  return (
    joined === UserRoles.CUSTOMER ||
    joined === `${UserRoles.CUSTOMER},${UserRoles.SELLER}` ||
    joined === UserRoles.ADMIN ||
    joined === UserRoles.SUPER_ADMIN
  );
}

export function assertValidRoleCombination(roles: readonly UserRoles[]): void {
  if (!isValidRoleCombination(roles)) {
    throw new Error(`Invalid role combination: ${roles.join(",")}`);
  }
}
