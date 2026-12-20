import { z } from "zod";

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
  becomeSellerSchema,
};
