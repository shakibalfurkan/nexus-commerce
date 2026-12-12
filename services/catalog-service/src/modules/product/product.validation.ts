import { z } from "zod";
import { SLUG_PATTERN } from "../../utils/slug.js";
import { PRODUCT_STATUSES, type ProductSort } from "./product.types.js";

const slugField = z
  .string()
  .trim()
  .regex(SLUG_PATTERN, "Slug must be lowercase words separated by hyphens")
  .max(80);

const objectIdField = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id format");
const urlField = z.string().trim().url().max(2048);

const currencyField = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z]{3}$/.test(v), "Currency must be an ISO 4217 code");

const attributeSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
    value: z.string().trim().min(1).max(100),
  })
  .strict();

const productBody = {
  title: z.string().trim().min(1).max(120),
  slug: slugField.optional(),
  description: z.string().trim().max(10000).optional(),
  priceAmountMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  priceCurrency: currencyField,
  images: z.array(urlField).max(10).optional(),
  attributes: z.array(attributeSchema).max(20).optional(),
  categoryId: objectIdField,
  status: z.enum(["DRAFT", "ACTIVE"]).optional(),
};

export const ProductValidation = {
  createProductSchema: z.object({ body: z.object(productBody).strict() }),

  updateProductSchema: z.object({
    body: z
      .object({
        title: productBody.title.optional(),
        description: z.string().trim().max(10000).optional(),
        priceAmountMinor: productBody.priceAmountMinor.optional(),
        priceCurrency: currencyField.optional(),
        images: z.array(urlField).max(10).optional(),
        attributes: z.array(attributeSchema).max(20).optional(),
        categoryId: objectIdField.optional(),
        status: z.enum(PRODUCT_STATUSES).optional(),
      })
      .strict()
      .refine((b) => Object.keys(b).length > 0, { message: "At least one field is required" }),
    params: z.object({ id: objectIdField }),
  }),

  productIdParamsSchema: z.object({ params: z.object({ id: objectIdField }) }),

  adminStatusSchema: z.object({
    body: z.object({ status: z.enum(["ACTIVE", "ARCHIVED"]) }).strict(),
    params: z.object({ id: objectIdField }),
  }),

  productSlugParamsSchema: z.object({ params: z.object({ slug: slugField }) }),

  deleteImageSchema: z.object({
    body: z.object({ url: urlField }).strict(),
    params: z.object({ id: objectIdField }),
  }),

  publicListQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: z.coerce.number().int().min(1).default(20).transform((v) => Math.min(v, 50)),
      q: z.string().trim().max(100).optional(),
      categoryId: objectIdField.optional(),
      categorySlug: slugField.optional(),
      shopId: objectIdField.optional(),
      shopSlug: slugField.optional(),
      priceMinMinor: z.coerce.number().int().min(0).optional(),
      priceMaxMinor: z.coerce.number().int().min(0).optional(),
      sort: z
        .enum(["newest", "price_asc", "price_desc", "rating_desc", "relevance"] as const)
        .optional(),
      attr: z.union([z.string(), z.array(z.string())]).optional(),
    }),
  }),

  sellerListQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: z.coerce.number().int().min(1).default(20).transform((v) => Math.min(v, 50)),
      status: z.enum(PRODUCT_STATUSES).optional(),
      categoryId: objectIdField.optional(),
    }),
  }),

  adminListQuerySchema: z.object({
    query: z.object({
      cursor: z.string().max(2048).optional(),
      limit: z.coerce.number().int().min(1).default(20).transform((v) => Math.min(v, 50)),
      status: z.enum(PRODUCT_STATUSES).optional(),
      shopId: objectIdField.optional(),
      sellerId: z.uuid().optional(),
      categoryId: objectIdField.optional(),
    }),
  }),
};

export type PublicListQuery = {
  cursor?: string;
  limit: number;
  q?: string;
  categoryId?: string;
  categorySlug?: string;
  shopId?: string;
  shopSlug?: string;
  priceMinMinor?: number;
  priceMaxMinor?: number;
  sort?: ProductSort;
  attr?: string | string[];
};
