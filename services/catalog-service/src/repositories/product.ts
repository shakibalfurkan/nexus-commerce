import mongoose, { type ClientSession, type Types } from "mongoose";
import { ProductModel, type ProductDocument } from "../modules/product/product.model.js";
import type {
  ProductAttribute,
  ProductImageRef,
  ProductSort,
  ProductStatus,
  ShopSummaryDTO,
} from "../modules/product/product.types.js";
import type { CursorPaginationResult } from "../types/database.types.js";
import { decodeCursor, encodeCursor, paginateResult } from "../pagination/cursorPagination.js";
import { BadRequestError } from "@nexus/errors";
import type { PipelineStage } from "mongoose";

export interface CreateProductRecord {
  shopId: string;
  sellerId: string;
  categoryId: string;
  title: string;
  slug: string;
  description: string;
  priceAmountMinor: number;
  priceCurrency: string;
  images: ProductImageRef[];
  attributes: ProductAttribute[];
  status: ProductStatus;
}

export async function createProduct(
  data: CreateProductRecord,
  session: ClientSession,
): Promise<ProductDocument> {
  const [product] = await ProductModel.create([data], { session });
  return product!;
}

export async function findById(
  id: string,
  session?: ClientSession,
): Promise<ProductDocument | null> {
  return ProductModel.findById(id).session(session ?? null).exec();
}

export async function findBySlug(slug: string): Promise<ProductDocument | null> {
  return ProductModel.findOne({ slug }).exec();
}

export async function findOwnById(
  id: string,
  sellerId: string,
  session?: ClientSession,
): Promise<ProductDocument | null> {
  return ProductModel.findOne({ _id: id, sellerId }).session(session ?? null).exec();
}

export async function existsBySlug(slug: string): Promise<boolean> {
  return ProductModel.exists({ slug }).then(Boolean);
}

export async function updateProduct(
  id: string | Types.ObjectId,
  set: Record<string, unknown>,
  session: ClientSession,
): Promise<ProductDocument | null> {
  return ProductModel.findByIdAndUpdate(
    id,
    { $set: set, $inc: { version: 1 } },
    { new: true, session },
  ).exec();
}

export async function countByCategory(categoryId: string): Promise<number> {
  return ProductModel.countDocuments({ categoryId }).exec();
}

// ─── Seller/admin lists (find-based, newest first) ───

function newestCursorWhere(
  where: Record<string, unknown>,
  cursor?: string,
): Record<string, unknown> {
  if (!cursor) return where;
  let decoded;
  try {
    decoded = decodeCursor(cursor);
  } catch {
    throw new BadRequestError("Invalid cursor", "cursor");
  }
  const vDate = new Date(String(decoded.v));
  return {
    ...where,
    $or: [
      { createdAt: { $lt: vDate } },
      { createdAt: vDate, _id: { $lt: decoded.id } },
    ],
  };
}

function toPage<T extends { createdAt: Date }>(
  rows: T[],
  limit: number,
  idOf: (row: T) => string,
): CursorPaginationResult<T> {
  return paginateResult(rows, limit, (row) => row.createdAt.toISOString(), idOf);
}

export async function listOwn(params: {
  sellerId: string;
  cursor?: string;
  limit: number;
  status?: string;
  categoryId?: string;
}): Promise<CursorPaginationResult<ProductDocument>> {
  const where: Record<string, unknown> = { sellerId: params.sellerId };
  if (params.status) where.status = params.status;
  if (params.categoryId) where.categoryId = params.categoryId;
  const rows = await ProductModel.find(newestCursorWhere(where, params.cursor))
    .sort({ createdAt: -1, _id: -1 })
    .limit(params.limit + 1)
    .exec();
  return toPage(rows, params.limit, (r) => String(r._id));
}

export async function listAdmin(params: {
  cursor?: string;
  limit: number;
  status?: string;
  shopId?: string;
  sellerId?: string;
  categoryId?: string;
}): Promise<CursorPaginationResult<ProductDocument>> {
  const where: Record<string, unknown> = {};
  if (params.status) where.status = params.status;
  if (params.shopId) where.shopId = params.shopId;
  if (params.sellerId) where.sellerId = params.sellerId;
  if (params.categoryId) where.categoryId = params.categoryId;
  const rows = await ProductModel.find(newestCursorWhere(where, params.cursor))
    .sort({ createdAt: -1, _id: -1 })
    .limit(params.limit + 1)
    .exec();
  return toPage(rows, params.limit, (r) => String(r._id));
}

// ─── Public reads (aggregation with ACTIVE-shop join) ───

export interface PublicProductRow {
  product: ProductDocument;
  shop: ShopSummaryDTO;
}

function cursorMatchForSort(
  sort: ProductSort,
  cursor?: string,
): Record<string, unknown> | null {
  if (!cursor) return null;
  let decoded;
  try {
    decoded = decodeCursor(cursor);
  } catch {
    throw new BadRequestError("Invalid cursor", "cursor");
  }
  switch (sort) {
    case "price_asc":
      return {
        $or: [
          { priceAmountMinor: { $gt: Number(decoded.v) } },
          { priceAmountMinor: Number(decoded.v), _id: { $gt: decoded.id } },
        ],
      };
    case "price_desc":
      return {
        $or: [
          { priceAmountMinor: { $lt: Number(decoded.v) } },
          { priceAmountMinor: Number(decoded.v), _id: { $lt: decoded.id } },
        ],
      };
    case "rating_desc":
      return {
        $or: [
          { ratingAvg: { $lt: Number(decoded.v) } },
          { ratingAvg: Number(decoded.v), _id: { $lt: decoded.id } },
        ],
      };
    case "relevance":
      return {
        $or: [
          { score: { $lt: Number(decoded.v) } },
          { score: Number(decoded.v), _id: { $gt: decoded.id } },
        ],
      };
    default: {
      const vDate = new Date(String(decoded.v));
      return {
        $or: [
          { createdAt: { $lt: vDate } },
          { createdAt: vDate, _id: { $lt: decoded.id } },
        ],
      };
    }
  }
}

export interface PublicListParams {
  match: Record<string, unknown>;
  sort: ProductSort;
  cursor?: string;
  limit: number;
  q?: string;
}

export async function listPublic(
  params: PublicListParams,
): Promise<CursorPaginationResult<PublicProductRow>> {
  const match: Record<string, unknown> = { ...params.match, status: "ACTIVE" };
  const stages: PipelineStage[] = [];

  // Mongo requires $text inside the FIRST $match stage of the pipeline.
  if (params.q) {
    stages.push({ $match: { ...match, $text: { $search: params.q } } });
    stages.push({ $addFields: { score: { $meta: "textScore" } } });
  } else {
    stages.push({ $match: match });
  }

  const cursorMatch = cursorMatchForSort(params.sort, params.cursor);
  if (cursorMatch) stages.push({ $match: cursorMatch });

  stages.push(
    {
      $lookup: {
        from: "shops",
        localField: "shopId",
        foreignField: "_id",
        as: "shopDoc",
      },
    },
    { $unwind: "$shopDoc" },
    {
      $match: {
        "shopDoc.status": "ACTIVE",
        "shopDoc.accountHidden": { $ne: true },
      },
    },
  );

  const sortStage: Record<string, 1 | -1> =
    params.sort === "price_asc"
      ? { priceAmountMinor: 1, _id: 1 }
      : params.sort === "price_desc"
        ? { priceAmountMinor: -1, _id: -1 }
        : params.sort === "rating_desc"
          ? { ratingAvg: -1, _id: -1 }
          : params.sort === "relevance"
            ? { score: -1, _id: 1 }
            : { createdAt: -1, _id: -1 };

  stages.push({ $sort: sortStage }, { $limit: params.limit + 1 });

  const rows = (await ProductModel.aggregate(stages).exec()) as Array<
    Record<string, unknown> & { shopDoc: Record<string, unknown>; score?: number }
  >;

  const hasMore = rows.length > params.limit;
  const slice = hasMore ? rows.slice(0, params.limit) : rows;

  const data: PublicProductRow[] = slice.map((row) => {
    const shopDoc = row.shopDoc;
    const shop: ShopSummaryDTO = {
      id: String(shopDoc._id),
      name: String(shopDoc.name),
      slug: String(shopDoc.slug),
      logo: (shopDoc.logoUrl as string | null) ?? null,
      ratingAvg: Number(shopDoc.ratingAvg ?? 0),
      ratingCount: Number(shopDoc.ratingCount ?? 0),
    };
    return { product: row as unknown as ProductDocument, shop };
  });

  const lastRow = slice[slice.length - 1];
  let nextCursor: string | null = null;
  if (lastRow) {
    const sortValue =
      params.sort === "price_asc" || params.sort === "price_desc"
        ? Number(lastRow.priceAmountMinor)
        : params.sort === "rating_desc"
          ? Number(lastRow.ratingAvg)
          : params.sort === "relevance"
            ? Number(lastRow.score ?? 0)
            : new Date(String(lastRow.createdAt)).toISOString();
    nextCursor = encodeCursor(sortValue, String(lastRow._id));
  }

  return { data, nextCursor, hasMore };
}

export async function findPublicBySlug(slug: string): Promise<PublicProductRow | null> {
  const rows = await ProductModel.aggregate([
    { $match: { slug, status: "ACTIVE" } },
    {
      $lookup: {
        from: "shops",
        localField: "shopId",
        foreignField: "_id",
        as: "shopDoc",
      },
    },
    { $unwind: "$shopDoc" },
    {
      $match: {
        "shopDoc.status": "ACTIVE",
        "shopDoc.accountHidden": { $ne: true },
      },
    },
    { $limit: 1 },
  ]).exec();
  const row = rows[0] as (Record<string, unknown> & { shopDoc: Record<string, unknown> }) | undefined;
  if (!row) return null;
  const shopDoc = row.shopDoc;
  return {
    product: row as unknown as ProductDocument,
    shop: {
      id: String(shopDoc._id),
      name: String(shopDoc.name),
      slug: String(shopDoc.slug),
      logo: (shopDoc.logoUrl as string | null) ?? null,
      ratingAvg: Number(shopDoc.ratingAvg ?? 0),
      ratingCount: Number(shopDoc.ratingCount ?? 0),
    },
  };
}

/** Same delta contract as shops (see shop repository applyRatingDelta). */
export async function applyRatingDelta(
  id: string | Types.ObjectId,
  ratingDelta: number,
  countDelta: number,
  session: ClientSession,
): Promise<void> {
  const updated = await ProductModel.findByIdAndUpdate(
    id,
    { $inc: { ratingSum: ratingDelta, ratingCount: countDelta } },
    { new: true, session },
  ).exec();
  if (!updated) return;
  if (updated.ratingCount < 0) {
    await ProductModel.findByIdAndUpdate(
      id,
      { $set: { ratingCount: 0, ratingSum: 0, ratingAvg: 0 } },
      { session },
    ).exec();
    return;
  }
  const avg =
    updated.ratingCount > 0
      ? Math.round((updated.ratingSum / updated.ratingCount) * 10) / 10
      : 0;
  await ProductModel.findByIdAndUpdate(id, { $set: { ratingAvg: avg } }, { session }).exec();
}

/** Public-visibility check by id (ACTIVE product of an ACTIVE shop). */
export async function findPublicById(id: string): Promise<boolean> {
  const rows = await ProductModel.aggregate([
    { $match: { _id: new mongoose.Types.ObjectId(id), status: "ACTIVE" } },
    {
      $lookup: {
        from: "shops",
        localField: "shopId",
        foreignField: "_id",
        as: "shopDoc",
      },
    },
    { $unwind: "$shopDoc" },
    {
      $match: {
        "shopDoc.status": "ACTIVE",
        "shopDoc.accountHidden": { $ne: true },
      },
    },
    { $limit: 1 },
  ]).exec();
  return rows.length > 0;
}

export async function findByIds(ids: string[]): Promise<ProductDocument[]> {
  if (ids.length === 0) return [];
  return ProductModel.find({ _id: { $in: ids } }).exec();
}
