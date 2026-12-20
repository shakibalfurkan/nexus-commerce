import type { ClientSession, Types } from "mongoose";
import { ShopModel, type ShopDocument } from "../modules/shop/shop.model.js";
import type { ShopSettings, ShopStatus } from "../modules/shop/shop.types.js";
import { decodeCursor } from "../pagination/cursorPagination.js";
import type { CursorPaginationResult } from "../types/database.types.js";

export interface CreateShopRecord {
  ownerId: string;
  name: string;
  slug: string;
  description?: string;
  logoUrl?: string;
  bannerUrl?: string;
  settings?: ShopSettings;
}

export async function createShop(
  data: CreateShopRecord,
  session: ClientSession,
): Promise<ShopDocument> {
  const [shop] = await ShopModel.create(
    [
      {
        ownerId: data.ownerId,
        name: data.name,
        slug: data.slug,
        description: data.description ?? null,
        logoUrl: data.logoUrl ?? null,
        bannerUrl: data.bannerUrl ?? null,
        settings: data.settings ?? {},
        status: "PENDING",
        accountHidden: false,
      },
    ],
    { session },
  );
  return shop!;
}

export async function findById(
  id: string,
  session?: ClientSession,
): Promise<ShopDocument | null> {
  return ShopModel.findById(id).session(session ?? null).exec();
}

export async function findByIds(ids: string[]): Promise<ShopDocument[]> {
  if (ids.length === 0) return [];
  return ShopModel.find({ _id: { $in: ids } }).exec();
}

export async function findByOwnerId(
  ownerId: string,
  session?: ClientSession,
): Promise<ShopDocument | null> {
  return ShopModel.findOne({ ownerId }).session(session ?? null).exec();
}

export async function findBySlug(
  slug: string,
  session?: ClientSession,
): Promise<ShopDocument | null> {
  return ShopModel.findOne({ slug }).session(session ?? null).exec();
}

export async function existsBySlug(slug: string): Promise<boolean> {
  return ShopModel.exists({ slug }).then(Boolean);
}

export async function existsByOwnerId(ownerId: string): Promise<boolean> {
  return ShopModel.exists({ ownerId }).then(Boolean);
}

/**
 * Applies a field patch and bumps the monotonic `version` in the same
 * update — every mutation path goes through here so event versions never
 * skip or repeat.
 */
export async function updateShop(
  id: string | Types.ObjectId,
  set: Record<string, unknown>,
  session: ClientSession,
): Promise<ShopDocument | null> {
  return ShopModel.findByIdAndUpdate(
    id,
    { $set: set, $inc: { version: 1 } },
    { new: true, session },
  ).exec();
}

/**
 * Rating aggregate delta inside the caller's transaction (review module is
 * the only caller). $inc sum/count, then stamp the derived average; a
 * negative count means a logic bug upstream — clamp + zero so the invariant
 * "count ≥ 0, avg ∈ [0,5]" always holds in stored data.
 */
export async function applyRatingDelta(
  id: string | Types.ObjectId,
  ratingDelta: number,
  countDelta: number,
  session: ClientSession,
): Promise<void> {
  const updated = await ShopModel.findByIdAndUpdate(
    id,
    { $inc: { ratingSum: ratingDelta, ratingCount: countDelta } },
    { new: true, session },
  ).exec();
  if (!updated) return;
  if (updated.ratingCount < 0) {
    await ShopModel.findByIdAndUpdate(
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
  await ShopModel.findByIdAndUpdate(id, { $set: { ratingAvg: avg } }, { session }).exec();
}

export async function listPublic(params: {
  cursor?: string;
  limit: number;
  q?: string;
}): Promise<CursorPaginationResult<ShopDocument>> {
  const where: Record<string, unknown> = {
    status: "ACTIVE",
    accountHidden: { $ne: true },
  };
  if (params.q) {
    const rx = new RegExp(params.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    where.name = rx;
  }
  if (params.cursor) {
    const c = decodeCursor(params.cursor);
    where.$or = [
      { createdAt: { $lt: new Date(String(c.v)) } },
      { createdAt: new Date(String(c.v)), _id: { $lt: c.id } },
    ];
  }
  const rows = await ShopModel.find(where)
    .sort({ createdAt: -1, _id: -1 })
    .limit(params.limit + 1)
    .exec();
  const hasMore = rows.length > params.limit;
  const data = hasMore ? rows.slice(0, params.limit) : rows;
  const last = data[data.length - 1];
  return {
    data,
    hasMore,
    nextCursor: last
      ? Buffer.from(
          JSON.stringify({ v: last.createdAt.toISOString(), id: String(last._id) }),
        ).toString("base64url")
      : null,
  };
}

export async function listAdmin(params: {
  cursor?: string;
  limit: number;
  status?: ShopStatus;
}): Promise<CursorPaginationResult<ShopDocument>> {
  const where: Record<string, unknown> = {};
  if (params.status) where.status = params.status;
  if (params.cursor) {
    const c = decodeCursor(params.cursor);
    where.$or = [
      { createdAt: { $lt: new Date(String(c.v)) } },
      { createdAt: new Date(String(c.v)), _id: { $lt: c.id } },
    ];
  }
  const rows = await ShopModel.find(where)
    .sort({ createdAt: -1, _id: -1 })
    .limit(params.limit + 1)
    .exec();
  const hasMore = rows.length > params.limit;
  const data = hasMore ? rows.slice(0, params.limit) : rows;
  const last = data[data.length - 1];
  return {
    data,
    hasMore,
    nextCursor: last
      ? Buffer.from(
          JSON.stringify({ v: last.createdAt.toISOString(), id: String(last._id) }),
        ).toString("base64url")
      : null,
  };
}
