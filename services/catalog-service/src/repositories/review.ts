import type { ClientSession } from "mongoose";
import { BadRequestError } from "@nexus/errors";
import { ReviewModel, type ReviewDocument } from "../modules/review/review.model.js";
import type { ReviewStatus } from "../modules/review/review.types.js";
import { decodeCursor } from "../pagination/cursorPagination.js";
import type { CursorPaginationResult } from "../types/database.types.js";

export interface CreateReviewRecord {
  productId: string;
  shopId: string;
  userId: string;
  rating: number;
  comment: string | null;
}

export async function createReview(
  data: CreateReviewRecord,
  session: ClientSession,
): Promise<ReviewDocument> {
  const [review] = await ReviewModel.create([{ ...data, status: "PENDING" }], { session });
  return review!;
}

export async function findById(
  id: string,
  session?: ClientSession,
): Promise<ReviewDocument | null> {
  return ReviewModel.findById(id).session(session ?? null).exec();
}

export async function findByProductAndUser(
  productId: string,
  userId: string,
  session?: ClientSession,
): Promise<ReviewDocument | null> {
  return ReviewModel.findOne({ productId, userId }).session(session ?? null).exec();
}

export async function updateReview(
  id: string,
  set: Record<string, unknown>,
  session: ClientSession,
): Promise<ReviewDocument | null> {
  return ReviewModel.findByIdAndUpdate(id, { $set: set }, { new: true, session }).exec();
}

/**
 * Status-guarded transition: only the caller whose expected-status
 * precondition still holds wins; concurrent moderators get null (no-op).
 */
export async function updateStatusGuarded(
  id: string,
  fromStatus: ReviewStatus,
  toStatus: ReviewStatus,
  session: ClientSession,
): Promise<ReviewDocument | null> {
  return ReviewModel.findOneAndUpdate(
    { _id: id, status: fromStatus },
    { $set: { status: toStatus } },
    { new: true, session },
  ).exec();
}

function newestWhere(where: Record<string, unknown>, cursor?: string): Record<string, unknown> {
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

function toPage(rows: ReviewDocument[], limit: number): CursorPaginationResult<ReviewDocument> {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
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

export async function listApprovedForProduct(
  productId: string,
  cursor: string | undefined,
  limit: number,
): Promise<CursorPaginationResult<ReviewDocument>> {
  const rows = await ReviewModel.find(
    newestWhere({ productId, status: "APPROVED" }, cursor),
  )
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .exec();
  return toPage(rows, limit);
}

export async function listAdmin(params: {
  cursor?: string;
  limit: number;
  status?: ReviewStatus;
  productId?: string;
  shopId?: string;
}): Promise<CursorPaginationResult<ReviewDocument>> {
  const where: Record<string, unknown> = {};
  if (params.status) where.status = params.status;
  if (params.productId) where.productId = params.productId;
  if (params.shopId) where.shopId = params.shopId;
  const rows = await ReviewModel.find(newestWhere(where, params.cursor))
    .sort({ createdAt: -1, _id: -1 })
    .limit(params.limit + 1)
    .exec();
  return toPage(rows, params.limit);
}
