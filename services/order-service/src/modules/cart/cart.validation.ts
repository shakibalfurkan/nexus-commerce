import { z } from "zod";

const productIdField = z
  .string()
  .regex(/^[a-f0-9]{24}$/, "Invalid product id format");

const quantityField = z.number().int().min(1).max(99);

export const CartValidation = {
  addCartItemSchema: z.object({
    body: z
      .object({
        productId: productIdField,
        quantity: quantityField,
      })
      .strict(),
  }),

  updateCartItemSchema: z.object({
    params: z.object({ productId: productIdField }),
    body: z
      .object({
        quantity: quantityField,
      })
      .strict(),
  }),

  cartItemParamsSchema: z.object({
    params: z.object({ productId: productIdField }),
  }),
};
