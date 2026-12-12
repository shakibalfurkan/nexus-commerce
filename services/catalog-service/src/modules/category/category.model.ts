import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface CategoryDocument extends Document {
  name: string;
  slug: string;
  parentId: Types.ObjectId | null;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new Schema<CategoryDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true },
    parentId: { type: Schema.Types.ObjectId, ref: "Category", default: null },
    description: { type: String, default: null, maxlength: 500 },
  },
  { timestamps: true, strict: true },
);

categorySchema.index({ parentId: 1, name: 1 });

export const CategoryModel =
  (mongoose.models.Category as mongoose.Model<CategoryDocument> | undefined) ??
  mongoose.model<CategoryDocument>("Category", categorySchema);
