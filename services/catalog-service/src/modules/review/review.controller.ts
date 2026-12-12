import type { Request, Response } from "express";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { ReviewService } from "./review.service.js";
import type { ReviewStatus, UpsertReviewInput } from "./review.types.js";

const upsertOwnReview = catchAsync(async (req: Request, res: Response) => {
  const result = await ReviewService.upsertOwnReview(
    req.user!.id,
    req.params.productId as string,
    req.body as UpsertReviewInput,
  );
  sendResponse(res, { statusCode: 200, success: true, message: "Review saved", data: result });
});

const getOwnReview = catchAsync(async (req: Request, res: Response) => {
  const result = await ReviewService.getOwnReview(req.user!.id, req.params.productId as string);
  sendResponse(res, { statusCode: 200, success: true, message: "Review retrieved", data: result });
});

const listPublicReviews = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await ReviewService.listPublicReviews(
    req.params.id as string,
    typeof q.cursor === "string" ? q.cursor : undefined,
    typeof q.limit === "number" ? q.limit : 20,
  );
  sendResponse(res, {
    statusCode: 200, success: true, message: "Reviews retrieved",
    data: result.data, meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  } as never);
});

const listAdminReviews = catchAsync(async (req: Request, res: Response) => {
  const q = req.validatedQuery ?? {};
  const result = await ReviewService.listAdminReviews({
    ...(typeof q.cursor === "string" ? { cursor: q.cursor } : {}),
    limit: typeof q.limit === "number" ? q.limit : 20,
    ...(typeof q.status === "string" ? { status: q.status as ReviewStatus } : {}),
    ...(typeof q.productId === "string" ? { productId: q.productId } : {}),
    ...(typeof q.shopId === "string" ? { shopId: q.shopId } : {}),
  });
  sendResponse(res, {
    statusCode: 200, success: true, message: "Reviews retrieved",
    data: result.data, meta: { nextCursor: result.nextCursor, hasMore: result.hasMore },
  } as never);
});

const moderateReview = catchAsync(async (req: Request, res: Response) => {
  const result = await ReviewService.moderateReview(
    req.params.id as string,
    req.body.status,
    req.user!.id,
  );
  sendResponse(res, { statusCode: 200, success: true, message: "Review moderated", data: result });
});

export const ReviewController = {
  upsertOwnReview,
  getOwnReview,
  listPublicReviews,
  listAdminReviews,
  moderateReview,
};
