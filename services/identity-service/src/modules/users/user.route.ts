import { Router } from "express";
import { UserController } from "./user.controller.js";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { UserRoles } from "../../generated/prisma/enums.js";

const router: Router = Router();

// Internal-only (HMAC): email lookup
// Owner self-service (JWT)
router.get("/me", authenticate, UserController.getUserMe);
router.delete("/me", authenticate, UserController.deleteMe);

// Admin-only by id
router.get("/:id", authenticate, requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN), UserController.getUserById);
router.delete("/:id", authenticate, requireRole(UserRoles.ADMIN, UserRoles.SUPER_ADMIN), UserController.deleteUser);
router.delete("/:id/hard", authenticate, requireRole(UserRoles.SUPER_ADMIN), UserController.hardDeleteUser);

// Internal-only restore (HMAC) with grace check in service

export const UserRoutes = router;
