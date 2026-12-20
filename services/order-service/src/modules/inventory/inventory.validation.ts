import { z } from "zod";

const productIdField = z
  .string()
  .regex(/^[a-f0-9]{24}$/, "Invalid product id format");

const limitField = z.coerce
  .number()
  .int()
  .min(1)
  .default(20)
  .transform((value) => Math.min(value, 50));

export const InventoryValidation = {
  listQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: limitField,
    }),
  }),

  productParamsSchema: z.object({
    params: z.object({ productId: productIdField }),
  }),

  updateStockSchema: z.object({
    params: z.object({ productId: productIdField }),
    body: z
      .object({
        stockOnHand: z.number().int().min(0).max(1_000_000),
      })
      .strict(),
  }),
};
