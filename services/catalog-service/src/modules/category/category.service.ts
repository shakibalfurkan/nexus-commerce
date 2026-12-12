import { BadRequestError, ConflictError, NotFoundError } from "@nexus/errors";
import * as CategoryRepository from "../../repositories/category.js";
import * as ProductRepository from "../../repositories/product.js";
import { withMongoTransaction } from "../../lib/mongoose.js";
import { isReservedSlug, slugCandidate, slugify } from "../../utils/slug.js";
import type { CategoryDocument } from "./category.model.js";
import {
  toCategoryDTO,
  type CategoryDTO,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from "./category.types.js";

const MAX_DEPTH = 10;

async function resolveSlug(
  name: string,
  supplied?: string,
  excludeId?: string,
): Promise<string> {
  if (supplied) {
    if (isReservedSlug(supplied)) throw new BadRequestError("Slug is reserved", "slug");
    if (await CategoryRepository.existsBySlug(supplied, excludeId)) {
      throw new ConflictError("Category slug already exists", "slug");
    }
    return supplied;
  }
  const base = slugify(name);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const candidate = slugCandidate(base, attempt);
    if (isReservedSlug(candidate)) continue;
    if (!(await CategoryRepository.existsBySlug(candidate, excludeId))) {
      return candidate;
    }
  }
  throw new ConflictError("Could not generate a unique category slug", "slug");
}

async function assertParentExists(parentId?: string | null): Promise<void> {
  if (!parentId) return;
  const parent = await CategoryRepository.findById(parentId);
  if (!parent) throw new BadRequestError("Parent category not found", "parentId");
}

/** Walks ancestors of `candidateParentId`; rejects cycles and depth > MAX_DEPTH. */
async function assertNoCycle(
  categoryId: string,
  candidateParentId: string,
): Promise<void> {
  let currentId: string | null = candidateParentId;
  let depth = 0;
  const seen = new Set<string>();
  while (currentId) {
    if (currentId === categoryId) {
      throw new BadRequestError("Category parent would create a cycle", "parentId");
    }
    if (seen.has(currentId)) {
      throw new BadRequestError("Category parent chain is corrupt", "parentId");
    }
    seen.add(currentId);
    depth++;
    if (depth > MAX_DEPTH) {
      throw new BadRequestError("Category depth limit exceeded", "parentId");
    }
    const current: CategoryDocument | null = await CategoryRepository.findById(currentId);
    if (!current) break;
    currentId = current.parentId ? String(current.parentId) : null;
  }
}

async function createCategory(input: CreateCategoryInput): Promise<CategoryDTO> {
  await assertParentExists(input.parentId);
  const slug = await resolveSlug(input.name, input.slug);
  const category = await withMongoTransaction(async (session) =>
    CategoryRepository.createCategory(
      {
        name: input.name,
        slug,
        parentId: input.parentId ?? null,
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
      session,
    ),
  );
  return toCategoryDTO(category);
}

async function listCategories(): Promise<CategoryDTO[]> {
  const rows = await CategoryRepository.listAll();
  return rows.map(toCategoryDTO);
}

async function updateCategory(id: string, input: UpdateCategoryInput): Promise<CategoryDTO> {
  const existing = await CategoryRepository.findById(id);
  if (!existing) throw new NotFoundError("Category not found", "id");

  const set: Record<string, unknown> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.slug !== undefined) {
    set.slug = await resolveSlug(input.name ?? existing.name, input.slug, id);
  }
  if (input.description !== undefined) set.description = input.description;
  if (input.parentId !== undefined) {
    if (input.parentId === id) {
      throw new BadRequestError("Category cannot be its own parent", "parentId");
    }
    await assertParentExists(input.parentId);
    if (input.parentId) await assertNoCycle(id, input.parentId);
    set.parentId = input.parentId;
  }

  const updated = await withMongoTransaction(async (session) => {
    const next = await CategoryRepository.updateCategory(id, set, session);
    if (!next) throw new NotFoundError("Category not found", "id");
    return next;
  });
  return toCategoryDTO(updated);
}

async function deleteCategory(id: string): Promise<void> {
  const existing = await CategoryRepository.findById(id);
  if (!existing) throw new NotFoundError("Category not found", "id");
  if ((await CategoryRepository.countChildren(id)) > 0) {
    throw new ConflictError("Category has child categories", "id");
  }
  if ((await ProductRepository.countByCategory(id)) > 0) {
    throw new ConflictError("Category has products", "id");
  }
  await withMongoTransaction(async (session) => {
    await CategoryRepository.deleteCategory(id, session);
  });
}

export const CategoryService = {
  createCategory,
  listCategories,
  updateCategory,
  deleteCategory,
};
