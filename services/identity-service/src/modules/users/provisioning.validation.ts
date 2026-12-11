import { z } from "zod";
import {
  emailField,
  firstNameField,
  lastNameField,
  phoneField,
  uuidField,
} from "./profileFields.js";

/**
 * Provisioning body shared by every role's account-provisioning endpoint.
 * Role modules extend the nested `profile` object with their own fields
 * (e.g. customer adds avatar/dateOfBirth) instead of redefining the base.
 */
export const provisioningBodySchema = z.object({
  id: uuidField,
  email: emailField,
  profile: z.object({
    firstName: firstNameField,
    lastName: lastNameField,
    phone: phoneField.optional(),
  }),
});
