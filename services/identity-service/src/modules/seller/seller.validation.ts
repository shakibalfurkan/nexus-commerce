import { z } from "zod";
import { AuthValidation } from "../auth/auth.validation.js";

const SellerRegisterRequestSchema = z.object({
  body: AuthValidation.registrationBodySchema
    .extend({
      acceptTerms: z.boolean().refine((val) => val === true, {
        message: "You must accept the Terms and Conditions to register",
      }),
      marketingOptIn: z.boolean().optional().default(false),
    })
    .strict(),
});

export const SellerValidation = {
  SellerRegisterRequestSchema,
};
