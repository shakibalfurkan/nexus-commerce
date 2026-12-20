import { ForbiddenError, NotFoundError } from "@nexus/errors";
import type { ClientSession } from "mongoose";
import * as ReviewRepository from "../../repositories/review.js";
import * as ProductRepository from "../../repositories/product.js";
import * as ShopRepository from "../../repositories/shop.js";
import { withMongoTransaction } from "../../lib/mongoose.js";
import logger from "../../utils/logger.js";
import type { ReviewDocument } from "./review.model.js";
import {
  toReviewDTO,
  type ReviewDTO,
  type ReviewStatus,
  type UpsertReviewInput,
} from "./review.types.js";

function normalizeComment(comment?: string): string | null {
  const trimmed = comment?.trim() ?? "";
  return trimmed ? trimmed : null;
}

async function applyDeltaFor(
  session: ClientSession,
  review: ReviewDocument,
  ratingDelta: number,
  countDelta: number,
): Promise<void> {
  if (ratingDelta === 0 && countDelta === 0) return;
  await ProductRepository.applyRatingDelta(review.productId, ratingDelta, countDelta, session);
  await ShopRepository.applyRatingDelta(review.shopId, ratingDelta, countDelta, session);
}

/**
 * Create-or-update own review (one per product+user, unique index).
 * Editing resets to PENDING (decision D6): an APPROVED review's contribution
 * is removed in the same transaction the edit lands.
 */
async function upsertOwnReview(
  userId: string,
  productId: string,
  input: UpsertReviewInput,
): Promise<ReviewDTO> {
  const review = await withMongoTransaction(async (session) => {
    const product = await ProductRepository.findById(productId, session);
    if (!product || product.status !== "ACTIVE") {
      throw new NotFoundError("Product not found", "productId");
    }
    const shop = await ShopRepository.findById(String(product.shopId), session);
    if (!shop || shop.status !== "ACTIVE" || shop.accountHidden) {
      throw new NotFoundError("Product not found", "productId");
    }
    if (product.sellerId === userId) {
      throw new ForbiddenError("Sellers cannot review their own products");
    }

    const existing = await ReviewRepository.findByProductAndUser(productId, userId, session);
    if (!existing) {
      return ReviewRepository.createReview(
        {
          productId,
          shopId: String(product.shopId),
          userId,
          rating: input.rating,
          comment: normalizeComment(input.comment),
        },
        session,
      );
    }

    if (existing.status === "APPROVED") {
      await applyDeltaFor(session, existing, -existing.rating, -1);
    }
    const updated = await ReviewRepository.updateReview(
      String(existing._id),
      {
        rating: input.rating,
        comment: normalizeComment(input.comment),
        status: "PENDING" as ReviewStatus,
      },
      session,
    );
    if (!updated) throw new NotFoundError("Review not found", "id");
    return updated;
  });

  return toReviewDTO(review, "own");
}

async function getOwnReview(userId: string, productId: string): Promise<ReviewDTO> {
  const review = await ReviewRepository.findByProductAndUser(productId, userId);
  if (!review) throw new NotFoundError("Review not found", "productId");
  return toReviewDTO(review, "own");
}

async function listPublicReviews(
  productId: string,
  cursor: string | undefined,
  limit: number,
): Promise<{ data: ReviewDTO[]; nextCursor: string | null; hasMore: boolean }> {
  if (!(await ProductRepository.findPublicById(productId))) {
    throw new NotFoundError("Product not found", "id");
  }
  const result = await ReviewRepository.listApprovedForProduct(productId, cursor, limit);
  return {
    data: result.data.map((r) => toReviewDTO(r, "public")),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

/**
 * Admin moderation. Status-guarded transition + aggregate delta commit
 * together; re-applying the current status is an idempotent no-op.
 */
async function moderateReview(
  reviewId: string,
  target: "APPROVED" | "REJECTED",
  actorId: string,
): Promise<ReviewDTO> {
  const review = await withMongoTransaction(async (session) => {
    const current = await ReviewRepository.findById(reviewId, session);
    if (!current) throw new NotFoundError("Review not found", "id");
    if (current.status === target) return current;

    const previousStatus = current.status;
    const updated = await ReviewRepository.updateStatusGuarded(
      reviewId,
      previousStatus,
      target,
      session,
    );
    if (!updated) {
      // Lost a concurrent moderation race — surface the winning state.
      const winner = await ReviewRepository.findById(reviewId, session);
      return winner ?? current;
    }

    if (target === "APPROVED") {
      await applyDeltaFor(session, updated, updated.rating, 1);
    } else if (previousStatus === "APPROVED") {
      await applyDeltaFor(session, updated, -updated.rating, -1);
    }
    return updated;
  });

  logger.info("Admin moderated review", { actorId, reviewId, status: target });
  return toReviewDTO(review, "admin");
}

async function listAdminReviews(params: {
  cursor?: string;
  limit: number;
  status?: ReviewStatus;
  productId?: string;
  shopId?: string;
}): Promise<{ data: ReviewDTO[]; nextCursor: string | null; hasMore: boolean }> {
  const result = await ReviewRepository.listAdmin(params);
  return {
    data: result.data.map((r) => toReviewDTO(r, "admin")),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

export const ReviewService = {
  upsertOwnReview,
  getOwnReview,
  listPublicReviews,
  moderateReview,
  listAdminReviews,
};
