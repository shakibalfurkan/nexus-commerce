import { Router } from "express";
import { UserController } from "./user.controller.js";
import { UserValidation } from "./user.validation.js";
import { validateRequest } from "@nexus/service-kit";
import {
  authenticate,
  requireActiveAccount,
  requireRole,
} from "../../middlewares/auth.js";
import { UserRoles } from "../../generated/prisma/enums.js";

/**
 * Admin-only account moderation — mounted at `/users`. Every route below the
 * router-level guard requires an ADMIN/SUPER_ADMIN session; permanent removal
 * additionally requires SUPER_ADMIN.
 */
const router: Router = Router();

router.use(
  authenticate,
  requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
);

router.post(
  "/:id/suspend",
  validateRequest(UserValidation.suspendSchema),
  UserController.suspendUser,
);

router.post(
  "/:id/reinstate",
  validateRequest(UserValidation.userIdParamSchema),
  UserController.reinstateUser,
);

router.post(
  "/:id/restore",
  validateRequest(UserValidation.userIdParamSchema),
  UserController.restoreUser,
);

router.get(
  "/:id",
  validateRequest(UserValidation.userIdParamSchema),
  UserController.getUserById,
);

router.delete(
  "/:id",
  validateRequest(UserValidation.userIdParamSchema),
  UserController.deleteUser,
);

router.delete(
  "/:id/hard",
  requireRole(UserRoles.SUPER_ADMIN),
  validateRequest(UserValidation.userIdParamSchema),
  UserController.hardDeleteUser,
);

export const UserAdminRoutes = router;
