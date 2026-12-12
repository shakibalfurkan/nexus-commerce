import { z } from "zod";
import { SLUG_PATTERN } from "../../utils/slug.js";

const slugField = z
  .string()
  .trim()
  .regex(SLUG_PATTERN, "Slug must be lowercase words separated by hyphens")
  .max(80);

const objectIdField = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id format");

export const CategoryValidation = {
  createCategorySchema: z.object({
    body: z
      .object({
        name: z.string().trim().min(1).max(80),
        slug: slugField.optional(),
        parentId: objectIdField.nullable().optional(),
        description: z.string().trim().max(500).optional(),
      })
      .strict(),
  }),

  updateCategorySchema: z.object({
    body: z
      .object({
        name: z.string().trim().min(1).max(80).optional(),
        slug: slugField.optional(),
        parentId: objectIdField.nullable().optional(),
        description: z.string().trim().max(500).nullable().optional(),
      })
      .strict()
      .refine((b) => Object.keys(b).length > 0, {
        message: "At least one field is required",
      }),
    params: z.object({ id: objectIdField }),
  }),

  categoryIdParamsSchema: z.object({
    params: z.object({ id: objectIdField }),
  }),
};
