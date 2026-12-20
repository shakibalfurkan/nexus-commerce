import { z } from "zod";

/**
 * identity-service produced auth domain events.
 */

export const AuthDomainEventTypes = {
  EMAIL_VERIFICATION_OTP_SENT: "email.verification.otp.sent",
  PASSWORD_RESET_REQUESTED: "password.reset.requested",
  ADMIN_INVITE_CREATED: "admin.invite.created",
  ACCOUNT_RESTORE_REQUESTED: "account.restore.requested",
} as const;

export type TAuthDomainEventType =
  (typeof AuthDomainEventTypes)[keyof typeof AuthDomainEventTypes];

export const EmailVerificationOtpEventSchema = z.object({
  eventType: z.literal(AuthDomainEventTypes.EMAIL_VERIFICATION_OTP_SENT),
  aggregateId: z.uuid(),
  payload: z.object({
    name: z.string().min(1),
    email: z.string(),
    otp: z.string(),
  }),
});

export type EmailVerificationOtpEvent = z.infer<
  typeof EmailVerificationOtpEventSchema
>;

export const PasswordResetRequestedEventSchema = z.object({
  eventType: z.literal(AuthDomainEventTypes.PASSWORD_RESET_REQUESTED),
  aggregateId: z.uuid(),
  payload: z.object({
    email: z.string(),
    resetUiLink: z.string(),
  }),
});

export type PasswordResetRequestedEvent = z.infer<
  typeof PasswordResetRequestedEventSchema
>;

/**
 * Super-admin created an admin invite. Consumed by notification-service only —
 * the invite link (and therefore the single-use token) travels in this payload
 * exactly like the password-reset link does.
 */
export const AdminInviteCreatedEventSchema = z.object({
  eventType: z.literal(AuthDomainEventTypes.ADMIN_INVITE_CREATED),
  aggregateId: z.uuid(),
  payload: z.object({
    email: z.string(),
    inviteLink: z.string(),
    expiresAt: z.iso.datetime(),
  }),
});

export type AdminInviteCreatedEvent = z.infer<
  typeof AdminInviteCreatedEventSchema
>;

export const AccountRestoreRequestedEventSchema = z.object({
  eventType: z.literal(AuthDomainEventTypes.ACCOUNT_RESTORE_REQUESTED),
  aggregateId: z.uuid(),
  payload: z.object({
    email: z.string(),
    otp: z.string(),
  }),
});

export type AccountRestoreRequestedEvent = z.infer<
  typeof AccountRestoreRequestedEventSchema
>;

export const AuthDomainEventSchema = z.discriminatedUnion("eventType", [
  EmailVerificationOtpEventSchema,
  PasswordResetRequestedEventSchema,
  AdminInviteCreatedEventSchema,
  AccountRestoreRequestedEventSchema,
]);

export type TAuthDomainEvent = z.infer<typeof AuthDomainEventSchema>;
