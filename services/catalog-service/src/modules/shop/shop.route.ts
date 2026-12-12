import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import { uploadImages } from "../../middlewares/uploadImages.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { ShopController } from "./shop.controller.js";
import { ShopValidation } from "./shop.validation.js";

/**
 * Shop surfaces — public storefront reads, seller self-service under
 * `/sellers/shop` (identity from the token, never a URL id), admin
 * moderation under `/admins/shops`.
 */
const router: Router = Router();

router.get(
  "/shops",
  rateLimiter({ maxRequests: 120, windowSeconds: 60, route: "list-shops" }),
  validateRequest(ShopValidation.listPublicQuerySchema),
  ShopController.listPublicShops,
);

router.get(
  "/shops/:slug",
  validateRequest(ShopValidation.publicShopParamsSchema),
  ShopController.getPublicShop,
);

router.post(
  "/sellers/shop",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({ maxRequests: 5, windowSeconds: 3600, route: "create-shop" }),
  validateRequest(ShopValidation.createShopSchema),
  ShopController.createShop,
);

router.get("/sellers/shop", authenticate, requireRole("SELLER"), ShopController.getOwnShop);

router.patch(
  "/sellers/shop",
  authenticate,
  requireRole("SELLER"),
  validateRequest(ShopValidation.updateShopSchema),
  ShopController.updateOwnShop,
);

router.patch(
  "/sellers/shop/settings",
  authenticate,
  requireRole("SELLER"),
  validateRequest(ShopValidation.updateSettingsSchema),
  ShopController.updateOwnSettings,
);

router.patch(
  "/sellers/shop/status",
  authenticate,
  requireRole("SELLER"),
  validateRequest(ShopValidation.sellerStatusSchema),
  ShopController.setOwnShopStatus,
);

router.post(
  "/sellers/shop/logo",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({ maxRequests: 20, windowSeconds: 3600, route: "upload-shop-logo" }),
  uploadImages("logo", 1),
  ShopController.uploadShopImage("logo"),
);

router.post(
  "/sellers/shop/banner",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({ maxRequests: 20, windowSeconds: 3600, route: "upload-shop-banner" }),
  uploadImages("banner", 1),
  ShopController.uploadShopImage("banner"),
);

router.get(
  "/admins/shops",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(ShopValidation.listAdminQuerySchema),
  ShopController.adminListShops,
);

router.patch(
  "/admins/shops/:id/status",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(ShopValidation.adminStatusSchema),
  ShopController.adminSetShopStatus,
);

export const ShopRoutes = router;
