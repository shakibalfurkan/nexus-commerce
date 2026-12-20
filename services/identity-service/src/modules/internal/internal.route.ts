import { Router } from "express";
import verifyInternalCall from "../../middlewares/verifyInternalCall.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { UserController } from "../users/user.controller.js";
import { UserValidation } from "../users/user.validation.js";

/**
 * Signed service-to-service surface, mounted at `/internal`. The gateway
 * blocks `/api/v1/internal/*` from public traffic; every route here requires
 * the HMAC signature first, then validation.
 */
const router: Router = Router();

router.use(verifyInternalCall);

router.get(
  "/users/:id/status",
  validateRequest(UserValidation.userIdParamSchema),
  UserController.getAccountStatus,
);

export const InternalRoutes = router;
