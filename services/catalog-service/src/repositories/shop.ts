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

export async function listPublic(params: {
  cursor?: string;
  limit: number;
  q?: string;
}): Promise<CursorPaginationResult<ShopDocument>> {
  const where: Record<string, unknown> = { status: "ACTIVE" };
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
