/**
 * Admin surface.
 *
 * Admin accounts can never self-register: the only creation path is consuming a
 * single-use invite. Invite creation is a SUPER_ADMIN-guarded action inside
 * this module.
 */

export interface IAdminInviteAcceptDTO {
  password: string;
  name: string;
}

export interface ICreatedAdminInvite {
  id: string;
  email: string;
  expiresAt: string;
}

export type TInviteValidationStatus =
  | "PENDING"
  | "CONSUMED"
  | "INVALID";

export interface IInviteValidationResult {
  valid: boolean;
  status: TInviteValidationStatus;
  email?: string;
  expiresAt?: string;
}
