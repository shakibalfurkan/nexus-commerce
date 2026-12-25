import { Router } from "express";
import { SellerController } from "./seller.controller.js";
import { AuthValidation } from "../auth/auth.validation.js";
import { validateRequest } from "@nexus/service-kit";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import { CLIENT_SURFACE } from "../../config/clientSurfaces.js";
import { attachClientSurface } from "../../utils/clientSurface.js";
import { registerSurfaceSessionRoutes } from "../auth/session.route.js";

/**
 * Seller-app surface — mounted at `/sellers`. Sign-up creates a
 * `[CUSTOMER, SELLER]` account immediately and sends the verification OTP.
 */
const router: Router = Router();

router.use(attachClientSurface(CLIENT_SURFACE.SELLER));
registerSurfaceSessionRoutes(router);

router.post(
  "/register",
  rateLimiter({
    maxRequests: 5,
    windowSeconds: 300,
    route: "register-seller",
  }),
  validateRequest(AuthValidation.selfServiceRegistrationSchema),
  SellerController.registerSeller,
);

router.post(
  "/login",
  rateLimiter({
    maxRequests: 5,
    windowSeconds: 60,
    route: "login-seller-app",
    perEmail: true,
  }),
  validateRequest(AuthValidation.loginValidationSchema),
  SellerController.loginSellerApp,
);

export const SellerRoutes = router;
