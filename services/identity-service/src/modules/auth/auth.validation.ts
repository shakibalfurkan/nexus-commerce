import z from "zod";
import {
  emailField,
  firstNameField,
  lastNameField,
} from "../users/profileFields.js";

/**
 * Shared auth validation primitives + the schemas for the surface-agnostic
 * session routes. Field-level primitives (email, phone, names) live in
 * `users/profileFields.ts` so auth and every role module validate them exactly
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
 * with their own fields (phone, terms, marketing opt-in) instead of repeating
 * the shared fields and the password-match refinement.
 */
const registrationBodySchema = z
  .object({
    firstName: firstNameField,
    lastName: lastNameField,
    email: emailField,
    password: passwordSchema,
    confirmPassword: confirmPasswordField,
  })
  .refine(passwordsMatch, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

/**
 * Request bodies reused by several surface-agnostic endpoints. `email` and
 * `email + otp` are the only two shapes, so they are declared once.
 */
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

const requestPasswordResetValidationSchema = emailBodySchema;

const verifyPasswordResetValidationSchema = z.object({
  body: z.object({
    resetToken: z.string().min(1, "Reset token is required"),
    newPassword: passwordSchema,
  }),
});

const requestAccountRestoreValidationSchema = emailBodySchema;

const verifyAccountRestoreValidationSchema = emailOtpBodySchema;

/**
 * Registration OTP steps are identical for every self-registerable role; the
 * controller supplies the role, so these bodies are defined once here.
 */
const verifyRegistrationSchema = emailOtpBodySchema;

const resendOtpSchema = emailBodySchema;

export const AuthValidation = {
  requestAccountRestoreValidationSchema,
  verifyAccountRestoreValidationSchema,
  verifyRegistrationSchema,
  resendOtpSchema,
  passwordSchema,
  otpSchema,
  confirmPasswordField,
  passwordsMatch,
  registrationBodySchema,
  loginValidationSchema,
  requestPasswordResetValidationSchema,
  verifyPasswordResetValidationSchema,
};
