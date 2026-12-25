import { Router } from "express";
import { CustomerController } from "./customer.controller.js";
import { CustomerValidation } from "./customer.validation.js";
import { AuthValidation } from "../auth/auth.validation.js";
import { validateRequest } from "@nexus/service-kit";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import { authenticate, requireRole } from "../../middlewares/auth.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import { CLIENT_SURFACE } from "../../config/clientSurfaces.js";
import { attachClientSurface } from "../../utils/clientSurface.js";
import { registerSurfaceSessionRoutes } from "../auth/session.route.js";

/**
 * Customer-app surface — mounted at `/customers`.
 *
 * The prefix names the surface, so a seller app can never be served by a
 * customer-app endpoint (enforced again by the X-Client-Type guard inside the
 * service).
 */
const router: Router = Router();

router.use(attachClientSurface(CLIENT_SURFACE.CUSTOMER));
registerSurfaceSessionRoutes(router);

router.post(
  "/register",
  rateLimiter({
    maxRequests: 5,
    windowSeconds: 300,
    route: "register-customer",
  }),
  validateRequest(AuthValidation.selfServiceRegistrationSchema),
  CustomerController.registerCustomer,
);

router.post(
  "/login",
  rateLimiter({
    maxRequests: 5,
    windowSeconds: 60,
    route: "login-customer-app",
    perEmail: true,
  }),
  validateRequest(AuthValidation.loginValidationSchema),
  CustomerController.loginCustomerApp,
);

router.post(
  "/me/become-seller",
  authenticate,
  requireRole(UserRoles.CUSTOMER),
  rateLimiter({
    maxRequests: 5,
    windowSeconds: 3600,
    route: "become-seller",
  }),
  validateRequest(CustomerValidation.becomeSellerSchema),
  CustomerController.becomeSeller,
);

export const CustomerRoutes = router;
