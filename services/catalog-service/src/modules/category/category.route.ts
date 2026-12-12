import { Router } from "express";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { CategoryController } from "./category.controller.js";
import { CategoryValidation } from "./category.validation.js";

const router: Router = Router();

router.get("/categories", CategoryController.listCategories);

router.post(
  "/admins/categories",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(CategoryValidation.createCategorySchema),
  CategoryController.createCategory,
);

router.get(
  "/admins/categories",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  CategoryController.listCategories,
);

router.patch(
  "/admins/categories/:id",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(CategoryValidation.updateCategorySchema),
  CategoryController.updateCategory,
);

router.delete(
  "/admins/categories/:id",
  authenticate,
  requireRole("ADMIN", "SUPER_ADMIN"),
  validateRequest(CategoryValidation.categoryIdParamsSchema),
  CategoryController.deleteCategory,
);

export const CategoryRoutes = router;
