import type { ClientSession } from "mongoose";
import { CategoryModel, type CategoryDocument } from "../modules/category/category.model.js";

export interface CreateCategoryRecord {
  name: string;
  slug: string;
  parentId?: string | null;
  description?: string;
}

export async function createCategory(
  data: CreateCategoryRecord,
  session: ClientSession,
): Promise<CategoryDocument> {
  const [category] = await CategoryModel.create(
    [
      {
        name: data.name,
        slug: data.slug,
        parentId: data.parentId ?? null,
        description: data.description ?? null,
      },
    ],
    { session },
  );
  return category!;
}

export async function findById(id: string): Promise<CategoryDocument | null> {
  return CategoryModel.findById(id).exec();
}

export async function findBySlug(slug: string): Promise<CategoryDocument | null> {
  return CategoryModel.findOne({ slug }).exec();
}

export async function existsBySlug(slug: string, excludeId?: string): Promise<boolean> {
  const where: Record<string, unknown> = { slug };
  if (excludeId) where._id = { $ne: excludeId };
  return CategoryModel.exists(where).then(Boolean);
}

export async function listAll(): Promise<CategoryDocument[]> {
  return CategoryModel.find({}).sort({ name: 1 }).exec();
}

export async function updateCategory(
  id: string,
  set: Record<string, unknown>,
  session: ClientSession,
): Promise<CategoryDocument | null> {
  return CategoryModel.findByIdAndUpdate(
    id,
    { $set: set },
    { new: true, session },
  ).exec();
}

export async function countChildren(parentId: string): Promise<number> {
  return CategoryModel.countDocuments({ parentId }).exec();
}

export async function deleteCategory(
  id: string,
  session: ClientSession,
): Promise<void> {
  await CategoryModel.findByIdAndDelete(id).session(session).exec();
}
