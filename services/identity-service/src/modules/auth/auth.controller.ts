import type { Request, Response } from "express";
import { catchAsync } from "@nexus/service-kit";
import { sendResponse } from "@nexus/service-kit";
import { clearCookie } from "../../utils/cookieHandler.js";
import { deliverSessionTokens } from "../../utils/sendSessionResponse.js";
import { AuthService } from "./auth.service.js";
import { readRequestContext } from "../../utils/requestContext.js";
import { requireClientSurface } from "../../utils/clientSurface.js";
import type { TClientSurface } from "../../config/clientSurfaces.js";

/**
 * Session-level auth routes — surface-agnostic by design (a refresh token
 * carries its own active role, so no role gate applies here).
 */

function routeSurface(req: Request): TClientSurface {
  if (!req.clientSurface) {
    throw new Error("Session route is missing its surface middleware");
  }
  // Validates the route's surface mapping before any token is spent.
  requireClientSurface(req.clientSurface);
  return req.clientSurface;
}

const refreshToken = catchAsync(async (req: Request, res: Response) => {
  const surface = routeSurface(req);
  const surfaceConfig = requireClientSurface(surface);
  const token = String(
    req.cookies?.[surfaceConfig.cookies.refresh] ||
      req.body?.refreshToken ||
      "",
  );

  const result = await AuthService.refreshToken(token, surface);
  const delivered = deliverSessionTokens(
    res,
    { accessToken: result.accessToken, refreshToken: result.refreshToken },
    surface,
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Token refreshed successfully",
    data: {
      role: result.role,
      ...delivered,
    },
  });
});

const logout = catchAsync(async (req: Request, res: Response) => {
  const surface = routeSurface(req);
  const surfaceConfig = requireClientSurface(surface);
  const token = String(
    req.cookies?.[surfaceConfig.cookies.refresh] ||
      req.body?.refreshToken ||
      "",
  );

  // Logout responses carry Set-Cookie clearing instructions; never cache them.
  res.setHeader("Cache-Control", "no-store");
  await AuthService.logout(token, surface);

  // Dashboards own their cookies here; customer-web clears its own server-held
  // cookies after this BFF call. Only this route's surface is touched.
  if (surfaceConfig.tokenDelivery === "cookie") {
    clearCookie(res, surfaceConfig.cookies.access);
    clearCookie(res, surfaceConfig.cookies.refresh);
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Logged out successfully",
    data: null,
  });
});

const requestPasswordReset = catchAsync(async (req: Request, res: Response) => {
  const { clientType } = readRequestContext(req);

  await AuthService.requestPasswordReset(req.body.email, clientType);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message:
      "If an account with that email exists, a password reset link has been sent.",
    data: null,
  });
});

const verifyPasswordReset = catchAsync(async (req: Request, res: Response) => {
  await AuthService.verifyPasswordReset({
    resetToken: req.body.resetToken,
    newPassword: req.body.newPassword,
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Password has been reset successfully.",
    data: null,
  });
});

const requestAccountRestore = catchAsync(async (req: Request, res: Response) => {
  await AuthService.requestAccountRestore(req.body.email);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "If an account with that email exists, a restore OTP has been sent.",
    data: null,
  });
});

const verifyAccountRestore = catchAsync(async (req: Request, res: Response) => {
  await AuthService.verifyAccountRestore(req.body.email, req.body.otp);
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Account restored successfully.",
    data: null,
  });
});

export const AuthController = {
  requestAccountRestore,
  verifyAccountRestore,
  refreshToken,
  logout,
  requestPasswordReset,
  verifyPasswordReset,
};
