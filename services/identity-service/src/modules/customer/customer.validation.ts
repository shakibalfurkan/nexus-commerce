import z from "zod";
import { AuthValidation } from "../auth/auth.validation.js";
import {
  // avatarField,
  // dateOfBirthField,
  firstNameField,
  lastNameField,
  phoneField,
} from "../users/profileFields.js";
import { provisioningBodySchema } from "../users/provisioning.validation.js";

/**
 * Customer-app schemas. Shared registration fields come from
 * `AuthValidation.registrationBodySchema`; provisioning extends the common
 * body with the customer-only profile fields.
 */

const CustomerRegisterRequestSchema = z.object({
  body: AuthValidation.registrationBodySchema.extend({
    acceptTerms: z.boolean().refine((val) => val === true, {
      message: "You must accept the Terms and Conditions to register",
    }),
    marketingOptIn: z.boolean().optional().default(false),
  }),
});

// const provisioningSchema = z.object({
//   body: provisioningBodySchema.extend({
//     profile: provisioningBodySchema.shape.profile.extend({
//       avatar: avatarField.optional(),
//       dateOfBirth: dateOfBirthField.optional(),
//     }),
//   }),
// });

/** Self-service: a customer attaches the seller role to their own account. */
const becomeSellerSchema = z.object({
  body: z.object({
    firstName: firstNameField,
    lastName: lastNameField,
    phone: phoneField.optional(),
  }),
});

export const CustomerValidation = {
  CustomerRegisterRequestSchema,
  // provisioningSchema,
  becomeSellerSchema,
};
