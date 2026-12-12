import type { ReviewDocument } from "./review.model.js";

export const REVIEW_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface ReviewDTO {
  id: string;
  productId: string;
  shopId: string;
  /** Omitted in public DTOs (privacy: no cross-service user enumeration). */
  userId?: string;
  rating: number;
  comment: string | null;
  /** Omitted in public DTOs (public list only ever contains APPROVED). */
  status?: ReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export function toReviewDTO(review: ReviewDocument, scope: "public" | "own" | "admin"): ReviewDTO {
  return {
    id: String(review._id),
    productId: String(review.productId),
    shopId: String(review.shopId),
    ...(scope !== "public" ? { userId: review.userId } : {}),
    rating: review.rating,
    comment: review.comment ?? null,
    ...(scope !== "public" ? { status: review.status } : {}),
    createdAt: review.createdAt.toISOString(),
    updatedAt: review.updatedAt.toISOString(),
  };
}

export interface UpsertReviewInput {
  rating: number;
  comment?: string;
}
