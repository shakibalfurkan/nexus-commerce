import { z } from "zod";
import { REVIEW_STATUSES } from "./review.types.js";

const objectIdField = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id format");
const clampLimit = z.coerce
  .number()
  .int()
  .min(1)
  .default(20)
  .transform((v) => Math.min(v, 50));

export const ReviewValidation = {
  upsertReviewSchema: z.object({
    body: z
      .object({
        rating: z.number().int().min(1).max(5),
        comment: z.string().trim().max(1000).optional(),
      })
      .strict(),
    params: z.object({ productId: objectIdField }),
  }),

  ownReviewParamsSchema: z.object({ params: z.object({ productId: objectIdField }) }),

  publicReviewsParamsSchema: z.object({
    params: z.object({ id: objectIdField }),
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: clampLimit,
    }),
  }),

  adminListQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: clampLimit,
      status: z.enum(REVIEW_STATUSES).optional(),
      productId: objectIdField.optional(),
      shopId: objectIdField.optional(),
    }),
  }),

  adminStatusSchema: z.object({
    body: z.object({ status: z.enum(["APPROVED", "REJECTED"]) }).strict(),
    params: z.object({ id: objectIdField }),
  }),
};
