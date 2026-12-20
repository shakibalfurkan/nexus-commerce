import { Router } from "express";
import { UserController } from "./user.controller.js";
import { AuthValidation } from "../auth/auth.validation.js";
import { validateRequest } from "@nexus/service-kit";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import {
  authenticate,
  requireActiveAccount,
} from "../../middlewares/auth.js";

/**
 * Self-service account routes — mounted at `/users/me`. The subject always
 * comes from the JWT, never from a URL id.
 */
const router: Router = Router();

router.use(authenticate, requireActiveAccount());

router.get("/", UserController.getUserMe);

router.delete("/", UserController.deleteMe);

router.post(
  "/email/verify",
  rateLimiter({
    maxRequests: 10,
    windowSeconds: 300,
    route: "verify-email",
  }),
  validateRequest(AuthValidation.verifyEmailSchema),
  UserController.verifyMyEmail,
);

router.post(
  "/email/resend",
  rateLimiter({
    maxRequests: 3,
    windowSeconds: 300,
    route: "resend-email-verification",
  }),
  UserController.resendMyEmailVerification,
);

export const UserSelfServiceRoutes = router;
