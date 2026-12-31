import { z } from "zod";

const linkValue = z.coerce.string().min(1).optional().catch(undefined);

export const loginSearchSchema = z.object({
  from: linkValue,
  invited: linkValue,
  logout: linkValue,
  reset: linkValue,
  restored: linkValue,
});

export const acceptInviteSearchSchema = z.object({
  token: linkValue,
});

export const resetPasswordSearchSchema = z.object({
  resetToken: linkValue,
});

export const restoreSearchSchema = z.object({
  email: linkValue,
});

export const verifyEmailSearchSchema = z.object({
  welcome: linkValue,
});

export type LoginSearch = z.output<typeof loginSearchSchema>;
export type AcceptInviteSearch = z.output<typeof acceptInviteSearchSchema>;
export type ResetPasswordSearch = z.output<typeof resetPasswordSearchSchema>;
export type RestoreSearch = z.output<typeof restoreSearchSchema>;
export type VerifyEmailSearch = z.output<typeof verifyEmailSearchSchema>;
