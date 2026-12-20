import { z } from "zod";
import { AuthValidation } from "../auth/auth.validation.js";

/**
 * Customer-app schemas. Shared registration fields come from
 * `AuthValidation.registrationBodySchema`; customer signup requires the terms
 * checkbox and collects marketing opt-in.
 */
const CustomerRegisterRequestSchema = z.object({
  body: AuthValidation.registrationBodySchema
    .extend({
      acceptTerms: z.boolean().refine((val) => val === true, {
        message: "You must accept the Terms and Conditions to register",
      }),
      marketingOptIn: z.boolean().optional().default(false),
    })
    .strict(),
});

/** Self-service: a customer attaches the seller role to their own account. */
const becomeSellerSchema = z.object({
  body: z
    .object({
      acceptSellerTerms: z.boolean().refine((val) => val === true, {
        message: "You must accept the Seller Terms to become a seller",
      }),
    })
    .strict(),
});

export const CustomerValidation = {
  CustomerRegisterRequestSchema,
  becomeSellerSchema,
};
