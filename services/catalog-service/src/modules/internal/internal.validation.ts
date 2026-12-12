import { z } from "zod";

export const InternalValidation = {
  batchProductsSchema: z.object({
    body: z
      .object({
        productIds: z
          .array(z.string().regex(/^[a-f0-9]{24}$/, "Invalid product id"))
          .min(1)
          .max(100),
      })
      .strict(),
  }),
};
