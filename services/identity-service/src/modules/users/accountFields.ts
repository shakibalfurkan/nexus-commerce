import { z } from "zod";

/**
 * Shared identity field primitives. Account-level data is deliberately small:
 * one name, one email, and shipping-address fields for the address module.
 */

export const uuidField = z.uuid("Invalid UUID format");

export const emailField = z
  .string("Email must be a string")
  .trim()
  .toLowerCase()
  .pipe(z.email("Invalid email address"));

export const nameField = z
  .string("Name must be a string")
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must not exceed 100 characters");

export const phoneField = z
  .string("Phone must be a string")
  .trim()
  .regex(/^\+?[1-9]\d{6,14}$/, "Invalid phone number format");

export const optionalUrlField = z
  .url("Avatar must be a valid URL")
  .max(2048, "Avatar URL must not exceed 2048 characters");
