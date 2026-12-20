import mongoose, { Schema, type Document } from "mongoose";
import type { ShopSettings, ShopStatus } from "./shop.types.js";

export interface ShopDocument extends Document {
  ownerId: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  /** Cloudinary publicIds (hidden from DTOs; enable asset cleanup). */
  logoPublicId: string | null;
  bannerPublicId: string | null;
  status: ShopStatus;
  /** Admin-review metadata (reason required for REJECTED / SUSPENDED). */
  statusReason: string | null;
  statusReviewedBy: string | null;
  statusReviewedAt: Date | null;
  /**
   * Set by identity account events (suspended/deleted). Kept separate from
   * `status` so reinstating/restoring the account restores the exact admin
   * moderation outcome instead of overwriting it.
   */
  accountHidden: boolean;
  settings: ShopSettings;
  ratingAvg: number;
  ratingCount: number;
  ratingSum: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const shopSchema = new Schema<ShopDocument>(
  {
    ownerId: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: null, maxlength: 500 },
    logoUrl: { type: String, default: null },
    bannerUrl: { type: String, default: null },
    logoPublicId: { type: String, default: null },
    bannerPublicId: { type: String, default: null },
    status: {
      type: String,
      enum: ["PENDING", "ACTIVE", "REJECTED", "SUSPENDED"],
      default: "PENDING",
      index: true,
    },
    statusReason: { type: String, default: null, maxlength: 500 },
    statusReviewedBy: { type: String, default: null },
    statusReviewedAt: { type: Date, default: null },
    accountHidden: { type: Boolean, default: false, index: true },
    settings: {
      type: new Schema(
        {
          supportEmail: { type: String, maxlength: 254 },
          returnPolicy: { type: String, maxlength: 2000 },
          shippingPolicy: { type: String, maxlength: 2000 },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    ratingAvg: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    ratingSum: { type: Number, default: 0 },
    version: { type: Number, default: 1 },
  },
  { timestamps: true, strict: true },
);

shopSchema.index({ status: 1, accountHidden: 1, _id: -1 });

export const ShopModel =
  (mongoose.models.Shop as mongoose.Model<ShopDocument> | undefined) ??
  mongoose.model<ShopDocument>("Shop", shopSchema);
