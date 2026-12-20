import { z } from "zod";
import { SLUG_PATTERN } from "../../utils/slug.js";
import { SHOP_STATUSES } from "./shop.types.js";

const slugField = z
  .string()
  .trim()
  .regex(SLUG_PATTERN, "Slug must be lowercase words separated by hyphens")
  .max(80);

const urlField = z.string().trim().url().max(2048);

const settingsSchema = z
  .object({
    supportEmail: z.string().trim().email().max(254),
    returnPolicy: z.string().trim().max(2000),
    shippingPolicy: z.string().trim().max(2000),
  })
  .strict();

/** Admin moderation outcome; REJECTED/SUSPENDED require a reason. */
const adminStatusBodySchema = z
  .object({
    status: z.enum(["ACTIVE", "REJECTED", "SUSPENDED"]),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.status === "REJECTED" || value.status === "SUSPENDED") &&
      !value.reason
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: `A reason is required to mark a shop ${value.status}`,
      });
    }
  });

export const ShopValidation = {
  createShopSchema: z.object({
    body: z
      .object({
        name: z.string().trim().min(2).max(80),
        slug: slugField.optional(),
        description: z.string().trim().max(500).optional(),
        logo: urlField.optional(),
        banner: urlField.optional(),
        settings: settingsSchema.optional(),
      })
      .strict(),
  }),

  updateShopSchema: z.object({
    body: z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        description: z.string().trim().max(500).nullable().optional(),
        logo: urlField.nullable().optional(),
        banner: urlField.nullable().optional(),
      })
      .strict()
      .refine((b) => Object.keys(b).length > 0, {
        message: "At least one field is required",
      }),
  }),

  updateSettingsSchema: z.object({
    body: z.object({ settings: settingsSchema.partial() }).strict(),
  }),

  adminStatusSchema: z.object({
    body: adminStatusBodySchema,
    params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }),
  }),

  publicShopParamsSchema: z.object({
    params: z.object({ slug: slugField }),
  }),

  listPublicQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: z.coerce.number().int().min(1).default(20).transform((v) => Math.min(v, 50)),
      q: z.string().trim().max(100).optional(),
    }),
  }),

  listAdminQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: z.coerce.number().int().min(1).default(20).transform((v) => Math.min(v, 50)),
      status: z.enum(SHOP_STATUSES).optional(),
    }),
  }),
};
