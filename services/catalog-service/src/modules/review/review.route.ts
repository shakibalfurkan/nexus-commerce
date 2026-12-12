import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { ReviewController } from "./review.controller.js";
import { ReviewValidation } from "./review.validation.js";

const router: Router = Router();

router.get(
  "/products/:id/reviews",
  rateLimiter({ maxRequests: 120, windowSeconds: 60, route: "list-reviews" }),
  validateRequest(ReviewValidation.publicReviewsParamsSchema),
  ReviewController.listPublicReviews,
);

router.put(
  "/customers/products/:productId/review",
  authenticate,
  requireRole("CUSTOMER"),
  rateLimiter({ maxRequests: 10, windowSeconds: 60, route: "upsert-review", perUser: true }),
  validateRequest(ReviewValidation.upsertReviewSchema),
  ReviewController.upsertOwnReview,
);

router.get(
  "/customers/reviews/:productId",
  authenticate,
  requireRole("CUSTOMER"),
  validateRequest(ReviewValidation.ownReviewParamsSchema),
  ReviewController.getOwnReview,
);

router.get(
  "/admins/reviews",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(ReviewValidation.adminListQuerySchema),
  ReviewController.listAdminReviews,
);

router.patch(
  "/admins/reviews/:id/status",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(ReviewValidation.adminStatusSchema),
  ReviewController.moderateReview,
);

export const ReviewRoutes = router;
