import { Router } from "express";
import { AuthController } from "./auth.controller.js";
import { AuthValidation } from "./auth.validation.js";
import { validateRequest } from "@nexus/service-kit";
import { rateLimiter } from "../../middlewares/rateLimiter.js";

/**
 * Shared non-session auth routes — mounted at `/auth`. Session refresh and
 * logout live under each surface prefix (`/customers`, `/sellers`, `/admins`)
 * so the server derives the surface from the route, not a client header.
 */
const router: Router = Router();

router.post(
  "/forgot-password",
  rateLimiter({
    maxRequests: 3,
    windowSeconds: 300,
    route: "forgot-password",
  }),
  validateRequest(AuthValidation.requestPasswordResetValidationSchema),
  AuthController.requestPasswordReset,
);

router.post(
  "/reset-password",
  rateLimiter({
    maxRequests: 3,
    windowSeconds: 300,
    route: "reset-password",
  }),
  validateRequest(AuthValidation.verifyPasswordResetValidationSchema),
  AuthController.verifyPasswordReset,
);

router.post(
  "/restore/request",
  rateLimiter({ maxRequests: 3, windowSeconds: 300, route: "account-restore" }),
  validateRequest(AuthValidation.requestAccountRestoreValidationSchema),
  AuthController.requestAccountRestore,
);

router.post(
  "/restore/verify",
  rateLimiter({ maxRequests: 3, windowSeconds: 300, route: "account-restore-verify" }),
  validateRequest(AuthValidation.verifyAccountRestoreValidationSchema),
  AuthController.verifyAccountRestore,
);

export const AuthRoutes = router;
