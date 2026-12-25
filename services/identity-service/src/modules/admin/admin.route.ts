import { Router } from "express";
import { AdminController } from "./admin.controller.js";
import { AdminInviteRoutes } from "../adminInvite/adminInvite.route.js";
import { AuthValidation } from "../auth/auth.validation.js";
import { validateRequest } from "@nexus/service-kit";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import { CLIENT_SURFACE } from "../../config/clientSurfaces.js";
import { attachClientSurface } from "../../utils/clientSurface.js";
import { registerSurfaceSessionRoutes } from "../auth/session.route.js";

/**
 * Admin surface — mounted at `/admins`.
 *
 * There is deliberately NO registration route: an ADMIN account is only ever
 * created by consuming an invite. Invite creation is guarded at the route level
 * (`SUPER_ADMIN`), not merely hidden in a UI — an ordinary ADMIN holding a valid
 * session is rejected by `requireRole`.
 */
const router: Router = Router();

router.use(attachClientSurface(CLIENT_SURFACE.ADMIN));
registerSurfaceSessionRoutes(router);

router.use("/invites", AdminInviteRoutes);

// Stricter than the customer/seller surfaces (3 attempts per 5 minutes).
router.post(
  "/login",
  rateLimiter({
    maxRequests: 3,
    windowSeconds: 300,
    route: "login-admin",
    perEmail: true,
  }),
  validateRequest(AuthValidation.loginValidationSchema),
  AdminController.loginAdmin,
);

export const AdminRoutes = router;
