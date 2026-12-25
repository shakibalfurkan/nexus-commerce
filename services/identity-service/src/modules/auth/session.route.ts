import type { Router } from "express";
import { validateRequest } from "@nexus/service-kit";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import { AuthController } from "./auth.controller.js";
import { AuthValidation } from "./auth.validation.js";

/**
 * Registers refresh/logout under a surface-prefixed router. The parent router
 * attaches `req.clientSurface` via `attachClientSurface`, so cookie names and
 * token surface binding come from the matched route.
 */
export function registerSurfaceSessionRoutes(router: Router): void {
  router.post(
    "/refresh-token",
    rateLimiter({ maxRequests: 20, windowSeconds: 60, route: "refresh-token" }),
    validateRequest(AuthValidation.refreshTokenValidationSchema),
    AuthController.refreshToken,
  );

  router.post(
    "/logout",
    validateRequest(AuthValidation.logoutValidationSchema),
    AuthController.logout,
  );
}
