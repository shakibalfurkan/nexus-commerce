import z from "zod";
import { AuthValidation } from "../auth/auth.validation.js";
import { phoneField } from "../users/profileFields.js";
import { provisioningBodySchema } from "../users/provisioning.validation.js";

const SellerRegisterRequestSchema = z.object({
  body: AuthValidation.registrationBodySchema.extend({
    phone: phoneField.optional(),
  }),
});

const provisioningSchema = z.object({
  body: provisioningBodySchema,
});

export const SellerValidation = {
  SellerRegisterRequestSchema,
  provisioningSchema,
};
