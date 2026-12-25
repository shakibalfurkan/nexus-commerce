import type { Response } from "express";
import { sendResponse } from "@nexus/service-kit";
import { setCookie } from "./cookieHandler.js";
import {
  ACCESS_TOKEN_MAX_AGE_MS,
  REFRESH_TOKEN_MAX_AGE_MS,
} from "../constant/session.js";
import type { IAuthResult } from "../modules/auth/auth.interface.js";
import { requireClientSurface } from "./clientSurface.js";

export interface SessionTokens {
  accessToken?: string | undefined;
  refreshToken?: string | undefined;
}

/**
 * Single place that decides how tokens reach the caller:
 *
 *  - the customer storefront is server-rendered and keeps tokens in its own
 *    origin, so it receives them in the body;
 *  - the seller/admin dashboards are SPAs and receive surface-scoped httpOnly
 *    cookies (tokens never touch JS).
 *
 * Returns the tokens that should be placed in the response body (empty for
 * cookie-based surfaces).
 */
export function deliverSessionTokens(
  res: Response,
  tokens: SessionTokens,
  clientType: string | undefined,
): SessionTokens {
  // Every caller of this helper is returning tokens (in the body or as
  // cookies); never let an intermediary or browser cache the response.
  res.setHeader("Cache-Control", "no-store");

  const surface = requireClientSurface(clientType);

  if (surface.tokenDelivery === "body") {
    return tokens;
  }

  if (tokens.accessToken) {
    setCookie(
      res,
      surface.cookies.access,
      tokens.accessToken,
      ACCESS_TOKEN_MAX_AGE_MS,
    );
  }
  if (tokens.refreshToken) {
    setCookie(
      res,
      surface.cookies.refresh,
      tokens.refreshToken,
      REFRESH_TOKEN_MAX_AGE_MS,
    );
  }

  return {};
}

export function sendSessionResponse(
  res: Response,
  options: {
    result: IAuthResult;
    clientType: string | undefined;
    statusCode: number;
    message: string;
  },
): void {
  const { result, clientType, statusCode, message } = options;
  const { accessToken, refreshToken, ...credentialData } = result;
  const delivered = deliverSessionTokens(
    res,
    { accessToken, refreshToken },
    clientType,
  );

  sendResponse(res, {
    statusCode,
    success: true,
    message,
    data: {
      ...credentialData,
      ...(delivered.accessToken ? { accessToken: delivered.accessToken } : {}),
      ...(delivered.refreshToken
        ? { refreshToken: delivered.refreshToken }
        : {}),
    },
  });
}
