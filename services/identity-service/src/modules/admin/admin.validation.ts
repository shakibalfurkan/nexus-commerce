import z from "zod";
import { AuthValidation } from "../auth/auth.validation.js";
import {
  emailField,
  firstNameField,
  lastNameField,
  phoneField,
} from "../users/profileFields.js";
import { provisioningBodySchema } from "../users/provisioning.validation.js";

const inviteCreationSchema = z.object({
  body: z.object({
    email: emailField,
  }),
});

/**
 * Invite acceptance: the invitee sets their own password and profile name.
 * The email comes from the invite record, never from the request body.
 */
const inviteAcceptSchema = z.object({
  body: z.object({
    password: AuthValidation.passwordSchema,
    firstName: firstNameField,
    lastName: lastNameField,
    phone: phoneField.optional(),
  }),
});

const provisioningSchema = z.object({
  body: provisioningBodySchema,
});

export const AdminValidation = {
  inviteCreationSchema,
  provisioningSchema,
  inviteAcceptSchema,
};
