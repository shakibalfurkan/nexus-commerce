import { Router } from "express";
import { UserController } from "./user.controller.js";
import { UserValidation } from "./user.validation.js";
import { AuthValidation } from "../auth/auth.validation.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import {
  authenticate,
  requireActiveAccount,
  requireRole,
} from "../../middlewares/auth.js";
import { UserRoles } from "../../generated/prisma/enums.js";

const router: Router = Router();

// ─── Self-service (JWT subject, never a URL id) ───
router.get(
  "/me",
  authenticate,
  requireActiveAccount(),
  UserController.getUserMe,
);
router.delete(
  "/me",
  authenticate,
  requireActiveAccount(),
  UserController.deleteMe,
);

router.post(
  "/me/email/verify",
  authenticate,
  rateLimiter({
    maxRequests: 10,
    windowSeconds: 300,
    route: "verify-email",
  }),
  validateRequest(AuthValidation.verifyEmailSchema),
  UserController.verifyMyEmail,
);

router.post(
  "/me/email/resend",
  authenticate,
  rateLimiter({
    maxRequests: 3,
    windowSeconds: 300,
    route: "resend-email-verification",
  }),
  UserController.resendMyEmailVerification,
);

// ─── Admin-only account moderation ───
router.post(
  "/:id/suspend",
  authenticate,
  requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
  validateRequest(UserValidation.suspendSchema),
  UserController.suspendUser,
);

router.post(
  "/:id/reinstate",
  authenticate,
  requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
  validateRequest(UserValidation.userIdParamSchema),
  UserController.reinstateUser,
);

router.post(
  "/:id/restore",
  authenticate,
  requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
  validateRequest(UserValidation.userIdParamSchema),
  UserController.restoreUser,
);

router.get(
  "/:id",
  authenticate,
  requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
  validateRequest(UserValidation.userIdParamSchema),
  UserController.getUserById,
);

router.delete(
  "/:id",
  authenticate,
  requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
  validateRequest(UserValidation.userIdParamSchema),
  UserController.deleteUser,
);

router.delete(
  "/:id/hard",
  authenticate,
  requireRole(UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
  validateRequest(UserValidation.userIdParamSchema),
  UserController.hardDeleteUser,
);

export const UserRoutes = router;
