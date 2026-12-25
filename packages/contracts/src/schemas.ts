import { z } from "zod";
import { USER_ROLES } from "./constants";

export const MAX_PASSWORD_BYTES = 72;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Invalid email address"));

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long")
  .refine(
    (value) => new TextEncoder().encode(value).length <= MAX_PASSWORD_BYTES,
    "Password must not exceed 72 bytes",
  )
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(
    /[^A-Za-z0-9]/,
    "Password must contain at least one special character",
  );

export const nameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must not exceed 100 characters");

export const otpSchema = z
  .string()
  .trim()
  .length(6, "OTP must be exactly 6 digits")
  .regex(/^\d+$/, "OTP must contain only digits");

export const confirmPasswordSchema = z
  .string()
  .min(1, "Please confirm your password");

export const userRoleSchema = z.enum([
  USER_ROLES.CUSTOMER,
  USER_ROLES.SELLER,
  USER_ROLES.ADMIN,
  USER_ROLES.SUPER_ADMIN,
]);

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

export const registrationSchema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: confirmPasswordSchema,
    acceptTerms: z
      .boolean()
      .refine((value) => value === true, {
        message: "You must accept the Terms and Conditions to register",
      }),
    marketingOptIn: z.boolean().default(false),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

/**
 * Registration wire payload: identity-service validates `confirmPassword`
 * against `password` at the boundary, so the confirmation field stays on the
 * request even though it is never persisted.
 */
export const registerPayloadSchema = registrationSchema;

export const verifyEmailSchema = z.object({
  otp: otpSchema,
});

export const resendEmailSchema = z.object({}).strict();

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordFormSchema = z
  .object({
    resetToken: z.string().min(1, "Reset token is required"),
    newPassword: passwordSchema,
    confirmPassword: confirmPasswordSchema,
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const resetPasswordPayloadSchema = resetPasswordFormSchema.transform(
  ({ confirmPassword: _confirmPassword, ...payload }) => payload,
);

export const restoreRequestSchema = z.object({
  email: emailSchema,
});

export const restoreVerifySchema = z.object({
  email: emailSchema,
  otp: otpSchema,
});

export const becomeSellerSchema = z.object({
  acceptSellerTerms: z.boolean().refine((value) => value === true, {
    message: "You must accept the Seller Terms to become a seller",
  }),
});

export const adminInviteAcceptSchema = z
  .object({
    name: nameSchema,
    password: passwordSchema,
    confirmPassword: confirmPasswordSchema,
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const adminInviteAcceptPayloadSchema =
  adminInviteAcceptSchema.transform(
    ({ confirmPassword: _confirmPassword, ...payload }) => payload,
  );

export const adminInviteCreateSchema = z.object({
  email: emailSchema,
});

export type LoginInput = z.input<typeof loginSchema>;
export type LoginPayload = z.output<typeof loginSchema>;
export type RegistrationInput = z.input<typeof registrationSchema>;
export type RegistrationPayload = z.output<typeof registerPayloadSchema>;
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;
export type ResetPasswordFormInput = z.input<typeof resetPasswordFormSchema>;
export type ResetPasswordPayload = z.output<typeof resetPasswordPayloadSchema>;
export type RestoreRequestInput = z.input<typeof restoreRequestSchema>;
export type RestoreVerifyInput = z.input<typeof restoreVerifySchema>;
export type BecomeSellerInput = z.input<typeof becomeSellerSchema>;
export type AdminInviteAcceptInput = z.input<typeof adminInviteAcceptSchema>;
export type AdminInviteAcceptPayload = z.output<
  typeof adminInviteAcceptPayloadSchema
>;
export type AdminInviteCreateInput = z.input<typeof adminInviteCreateSchema>;

export const refreshResponseSchema = z.object({
  role: z.array(userRoleSchema),
  accessToken: z.string().optional(),
  refreshToken: z.string().optional(),
});

/** Refresh response for the SSR storefront, which always receives tokens in the body. */
export const bodyRefreshResponseSchema = refreshResponseSchema.extend({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

/** Backend `sendResponse` envelope for endpoints whose `data` is null. */
export const emptyResponseSchema = z.null();

export const sessionUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: z.array(userRoleSchema),
});

export const authSessionResponseSchema = sessionUserSchema.extend({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

export const userResponseSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  avatar: z.string().nullable(),
  role: z.array(userRoleSchema),
  emailVerifiedAt: z.string().nullable(),
  termsAcceptedAt: z.string(),
  marketingConsentAt: z.string().nullable(),
  suspendedAt: z.string().nullable(),
  suspensionReason: z.string().nullable(),
  lastLoginAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  deletedBy: z.enum(["SELF", "ADMIN"]).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const inviteValidationSchema = z.discriminatedUnion("valid", [
  z.object({
    valid: z.literal(true),
    status: z.literal("PENDING"),
    email: z.string(),
    expiresAt: z.string(),
  }),
  z.object({
    valid: z.literal(false),
    status: z.enum(["INVALID", "CONSUMED"]),
  }),
]);

export const createdInviteSchema = z.object({
  id: z.string(),
  email: z.string(),
  expiresAt: z.string(),
});

export const acceptedInviteSchema = z.object({
  id: z.string(),
  email: z.string(),
});

export type SessionUser = z.output<typeof sessionUserSchema>;
export type AuthSessionResponse = z.output<typeof authSessionResponseSchema>;
export type UserResponse = z.output<typeof userResponseSchema>;
export type RefreshResponse = z.output<typeof refreshResponseSchema>;
export type BodyRefreshResponse = z.output<typeof bodyRefreshResponseSchema>;
export type InviteValidation = z.output<typeof inviteValidationSchema>;
export type CreatedInvite = z.output<typeof createdInviteSchema>;
export type AcceptedInvite = z.output<typeof acceptedInviteSchema>;
