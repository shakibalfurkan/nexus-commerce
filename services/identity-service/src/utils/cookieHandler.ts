import type { Response } from "express";
import config from "../config/index.js";
import { REFRESH_TOKEN_MAX_AGE_MS } from "../constant/session.js";

/**
 * One source of truth for cookie attributes. `clearCookie` must send exactly
 * the attributes of `setCookie` or browsers keep the old cookie.
 */
const cookieAttributes = () => {
  const isProd = config.node_env === "production";
  return {
    httpOnly: true,
    secure: isProd,
    // Every browser flow reaches identity through a same-origin app rewrite,
    // so Lax is sufficient in production and avoids third-party cookie / None.
    sameSite: "lax" as const,
    path: "/",
    priority: "high" as const,
  };
};

export const setCookie = (
  res: Response,
  tokenName: string,
  tokenValue: string,
  maxAge: number = REFRESH_TOKEN_MAX_AGE_MS,
) => {
  res.cookie(tokenName, tokenValue, {
    ...cookieAttributes(),
    maxAge,
  });
};

export const clearCookie = (res: Response, tokenName: string): void => {
  res.clearCookie(tokenName, cookieAttributes());
};
