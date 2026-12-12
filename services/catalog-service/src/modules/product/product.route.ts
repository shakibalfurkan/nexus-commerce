import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import { uploadImages } from "../../middlewares/uploadImages.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { ProductController } from "./product.controller.js";
import { ProductValidation } from "./product.validation.js";

/**
 * Product surfaces: public storefront reads, seller self-service under
 * `/sellers/products`, admin moderation under `/admins/products`.
 * Multer stages uploads to disk (`uploads/`), services push them to
 * Cloudinary and delete the temp files — see middlewares/uploadImages.ts.
 */
const router: Router = Router();

router.get(
  "/products",
  rateLimiter({ maxRequests: 120, windowSeconds: 60, route: "list-products" }),
  validateRequest(ProductValidation.publicListQuerySchema),
  ProductController.listPublicProducts,
);

router.get(
  "/products/:slug",
  validateRequest(ProductValidation.productSlugParamsSchema),
  ProductController.getPublicProduct,
);

router.post(
  "/sellers/products",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({ maxRequests: 30, windowSeconds: 3600, route: "create-product" }),
  validateRequest(ProductValidation.createProductSchema),
  ProductController.createProduct,
);

router.get(
  "/sellers/products",
  authenticate,
  requireRole("SELLER"),
  validateRequest(ProductValidation.sellerListQuerySchema),
  ProductController.listOwnProducts,
);

router.get(
  "/sellers/products/:id",
  authenticate,
  requireRole("SELLER"),
  validateRequest(ProductValidation.productIdParamsSchema),
  ProductController.getOwnProduct,
);

router.patch(
  "/sellers/products/:id",
  authenticate,
  requireRole("SELLER"),
  validateRequest(ProductValidation.updateProductSchema),
  ProductController.updateProduct,
);

router.post(
  "/sellers/products/:id/images",
  authenticate,
  requireRole("SELLER"),
  rateLimiter({ maxRequests: 30, windowSeconds: 3600, route: "upload-product-image" }),
  validateRequest(ProductValidation.productIdParamsSchema),
  uploadImages("images", 10),
  ProductController.addProductImages,
);

router.delete(
  "/sellers/products/:id/images",
  authenticate,
  requireRole("SELLER"),
  validateRequest(ProductValidation.deleteImageSchema),
  ProductController.removeProductImage,
);

router.get(
  "/admins/products",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(ProductValidation.adminListQuerySchema),
  ProductController.listAdminProducts,
);

router.patch(
  "/admins/products/:id/status",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(ProductValidation.adminStatusSchema),
  ProductController.adminSetProductStatus,
);

export const ProductRoutes = router;
