import mongoose, { Schema, type Document, type Types } from "mongoose";
import type { ReviewStatus } from "./review.types.js";

export interface ReviewDocument extends Document {
  productId: Types.ObjectId;
  shopId: Types.ObjectId;
  userId: string;
  rating: number;
  comment: string | null;
  status: ReviewStatus;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<ReviewDocument>(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    shopId: { type: Schema.Types.ObjectId, ref: "Shop", required: true },
    userId: { type: String, required: true },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: { validator: (v: number) => Number.isInteger(v), message: "rating must be an integer" },
    },
    comment: { type: String, default: null, maxlength: 1000 },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
    },
  },
  { timestamps: true, strict: true },
);

reviewSchema.index({ productId: 1, userId: 1 }, { unique: true });
reviewSchema.index({ productId: 1, status: 1, createdAt: -1, _id: -1 });
reviewSchema.index({ shopId: 1, status: 1 });
reviewSchema.index({ status: 1, createdAt: -1, _id: -1 });

export const ReviewModel =
  (mongoose.models.Review as mongoose.Model<ReviewDocument> | undefined) ??
  mongoose.model<ReviewDocument>("Review", reviewSchema);
