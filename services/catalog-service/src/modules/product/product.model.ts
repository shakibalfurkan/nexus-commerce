import mongoose, { Schema, type Document, type Types } from "mongoose";
import type { ProductAttribute, ProductImageRef, ProductStatus } from "./product.types.js";

export interface ProductDocument extends Document {
  shopId: Types.ObjectId;
  sellerId: string;
  categoryId: Types.ObjectId;
  title: string;
  slug: string;
  description: string;
  priceAmountMinor: number;
  priceCurrency: string;
  images: ProductImageRef[];
  attributes: ProductAttribute[];
  status: ProductStatus;
  ratingAvg: number;
  ratingCount: number;
  ratingSum: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const imageSchema = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, default: null },
  },
  { _id: false },
);

const attributeSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 50 },
    value: { type: String, required: true, trim: true, maxlength: 100 },
  },
  { _id: false },
);

const productSchema = new Schema<ProductDocument>(
  {
    shopId: { type: Schema.Types.ObjectId, ref: "Shop", required: true },
    sellerId: { type: String, required: true },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: "", maxlength: 10000 },
    priceAmountMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isSafeInteger(v),
        message: "priceAmountMinor must be an integer in minor units",
      },
    },
    priceCurrency: { type: String, required: true, uppercase: true, match: /^[A-Z]{3}$/ },
    images: { type: [imageSchema], default: [] },
    attributes: { type: [attributeSchema], default: [] },
    status: {
      type: String,
      enum: ["DRAFT", "ACTIVE", "ARCHIVED"],
      default: "DRAFT",
    },
    ratingAvg: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    ratingSum: { type: Number, default: 0 },
    version: { type: Number, default: 1 },
  },
  { timestamps: true, strict: true },
);

productSchema.index({ shopId: 1, status: 1, createdAt: -1, _id: -1 });
productSchema.index({ categoryId: 1, status: 1, createdAt: -1, _id: -1 });
productSchema.index({ sellerId: 1, status: 1, createdAt: -1, _id: -1 });
productSchema.index({ "attributes.name": 1, "attributes.value": 1 });
productSchema.index({ status: 1, priceAmountMinor: 1, _id: 1 });
productSchema.index({ title: "text", description: "text" }, { name: "text_product", default_language: "english" });

export const ProductModel =
  (mongoose.models.Product as mongoose.Model<ProductDocument> | undefined) ??
  mongoose.model<ProductDocument>("Product", productSchema);
