import { Router } from "express";
import { AdminInviteController } from "./adminInvite.controller.js";
import { AdminInviteValidation } from "./adminInvite.validation.js";
import { validateRequest } from "@nexus/service-kit";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import {
  authenticate,
  requireActiveAccount,
  requireRole,
} from "../../middlewares/auth.js";
import { UserRoles } from "../../generated/prisma/enums.js";

/**
 * Admin invite lifecycle — mounted at `/admins/invites`.
 *
 * Creating an invite is guarded at the route level (`SUPER_ADMIN`), not merely
 * hidden in a UI — an ordinary ADMIN holding a valid session is rejected by
 * `requireRole`. Invite validation and acceptance are public (the invitee has
 * no account yet), so they are rate-limited instead.
 */
const router: Router = Router();

router.post(
  "/",
  rateLimiter({
    maxRequests: 10,
    windowSeconds: 300,
    route: "admin-invite-create",
  }),
  authenticate,
  requireRole(UserRoles.SUPER_ADMIN),
  requireActiveAccount(),
  validateRequest(AdminInviteValidation.inviteCreationSchema),
  AdminInviteController.createInvite,
);

router.get(
  "/:token",
  rateLimiter({
    maxRequests: 20,
    windowSeconds: 300,
    route: "admin-invite-validate",
  }),
  AdminInviteController.validateInvite,
);

router.post(
  "/:token/accept",
  rateLimiter({
    maxRequests: 5,
    windowSeconds: 300,
    route: "admin-invite-accept",
  }),
  validateRequest(AdminInviteValidation.inviteAcceptSchema),
  AdminInviteController.acceptInvite,
);

export const AdminInviteRoutes = router;
