import z from "zod";
import { emailField, nameField } from "../users/accountFields.js";

/**
 * Shared auth validation primitives + the schemas for the surface-agnostic
 * session routes. Field-level primitives (email, name) live in
 * `users/accountFields.ts` so auth and every role module validate them exactly
 * once.
 */

/**
 * Applied to NEW passwords only (registration, admin invite accept, reset).
 * Never trim: the password is hashed exactly as submitted, while login hashes
 * the raw input, so trimming here would silently store a different secret.
 */
const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long")
  // bcrypt only hashes the first 72 BYTES. Cap at the byte level (not chars)
  // so a multibyte password can never be silently truncated.
  .refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed 72 bytes",
  )
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(
    /[^A-Za-z0-9]/,
    "Password must contain at least one special character",
  );

const otpSchema = z
  .string()
  .length(6, "OTP must be exactly 6 digits")
  .regex(/^\d+$/, "OTP must contain only digits");

const confirmPasswordField = z
  .string("Password confirmation must be a string")
  .min(1, "Please confirm your password");

/** Shared `.refine` predicate for bodies with `password` + `confirmPassword`. */
const passwordsMatch = (data: {
  password: string;
  confirmPassword: string;
}): boolean => data.password === data.confirmPassword;

/**
 * Fields every self-registration form submits. Role modules `.extend()` this
 * with their own fields (terms, marketing consent) instead of repeating the
 * shared fields and the password-match refinement.
 */
const registrationBodySchema = z
  .object({
    name: nameField,
    email: emailField,
    password: passwordSchema,
    confirmPassword: confirmPasswordField,
  })
  .refine(passwordsMatch, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

/**
 * Full body for customer and seller self-service registration. The role
 * modules only differ in which roles the account receives; the submitted form
 * and its consent rules are identical.
 */
const selfServiceRegistrationSchema = z.object({
  body: registrationBodySchema
    .extend({
      acceptTerms: z.boolean().refine((val) => val === true, {
        message: "You must accept the Terms and Conditions to register",
      }),
      marketingOptIn: z.boolean().optional().default(false),
    })
    .strict(),
});

/**
 * Login only checks password PRESENCE — never re-validates an existing
 * credential against the current password policy, otherwise tightening the
 * policy would lock out every account created under the old one.
 */
const loginValidationSchema = z.object({
  body: z.object({
    email: emailField,
    password: z.string().min(1, "Password is required"),
  }),
});

const emailBodySchema = z.object({
  body: z.object({
    email: emailField,
  }),
});

const emailOtpBodySchema = z.object({
  body: z.object({
    email: emailField,
    otp: otpSchema,
  }),
});

const verifyEmailSchema = z.object({
  body: z.object({ otp: otpSchema }).strict(),
});

/**
 * Session routes can authenticate from an httpOnly cookie (no body fields) or
 * from a body token (SSR BFF). Anything else in the body is rejected.
 */
const refreshTokenBodySchema = z
  .object({
    refreshToken: z.string().min(1, "Refresh token must not be empty").optional(),
  })
  .strict();

const refreshTokenValidationSchema = z.object({
  body: refreshTokenBodySchema.optional().default({}),
});

const logoutValidationSchema = z.object({
  body: refreshTokenBodySchema.optional().default({}),
});

const requestPasswordResetValidationSchema = emailBodySchema;

const verifyPasswordResetValidationSchema = z.object({
  body: z.object({
    resetToken: z.string().min(1, "Reset token is required"),
    newPassword: passwordSchema,
  }),
});

const requestAccountRestoreValidationSchema = emailBodySchema;

const verifyAccountRestoreValidationSchema = emailOtpBodySchema;

export const AuthValidation = {
  requestAccountRestoreValidationSchema,
  verifyAccountRestoreValidationSchema,
  refreshTokenValidationSchema,
  logoutValidationSchema,
  passwordSchema,
  otpSchema,
  confirmPasswordField,
  passwordsMatch,
  registrationBodySchema,
  selfServiceRegistrationSchema,
  loginValidationSchema,
  requestPasswordResetValidationSchema,
  verifyPasswordResetValidationSchema,
  verifyEmailSchema,
};
