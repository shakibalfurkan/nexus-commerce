import { Router } from "express";
import { SellerController } from "./seller.controller.js";
import { SellerValidation } from "./seller.validation.js";
import { AuthValidation } from "../auth/auth.validation.js";
import validateRequest from "../../middlewares/validateRequest.js";
import { rateLimiter } from "../../middlewares/rateLimiter.js";

/**
 * Seller-app surface — mounted at `/sellers`. Sign-up creates a
 * `[CUSTOMER, SELLER]` account immediately and sends the verification OTP.
 */
const router: Router = Router();

router.post(
  "/register",
  rateLimiter({
    maxRequests: 5,
    windowSeconds: 300,
    route: "register-seller",
  }),
  validateRequest(SellerValidation.SellerRegisterRequestSchema),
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
