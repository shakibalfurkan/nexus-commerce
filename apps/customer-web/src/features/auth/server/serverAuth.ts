import "server-only";
import { cookies } from "next/headers";
import {
  API_PATHS,
  bodyRefreshResponseSchema,
  err,
  ok,
  type NormalizedApiError,
  type Result,
} from "@nexus/contracts";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  setSessionCookies,
  type SessionTokens,
} from "@/lib/server/authCookies";
import { signedClientIpHeaders } from "@/lib/server/clientIp";
import { gatewayRequest } from "@/lib/server/gateway";

export interface SessionCookieTokens {
  accessToken?: string;
  refreshToken?: string;
}

export function unauthenticatedError(): NormalizedApiError {
  return {
    status: 401,
    message: "Please sign in to continue.",
    code: "UNAUTHENTICATED",
    errorType: "UnauthorizedError",
    fieldErrors: {},
  };
}

export async function readSessionCookieTokens(): Promise<SessionCookieTokens> {
  const store = await cookies();
  const accessToken = store.get(ACCESS_COOKIE)?.value;
  const refreshToken = store.get(REFRESH_COOKIE)?.value;
  return {
    ...(accessToken ? { accessToken } : {}),
    ...(refreshToken ? { refreshToken } : {}),
  };
}

export async function requireAccessToken(): Promise<Result<string>> {
  const { accessToken } = await readSessionCookieTokens();
  if (!accessToken) return err(unauthenticatedError());
  return ok(accessToken);
}

/**
 * Best-effort refresh of the storefront's server-held session. The storefront
 * always receives its tokens in the JSON body, never via cookies from the
 * gateway. On success the new pair is persisted in the Next.js cookies.
 */
export async function refreshStorefrontTokens(
  refreshToken: string,
): Promise<Result<SessionTokens>> {
  const result = await gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.customers.refresh,
      body: { refreshToken },
      clientIpHeaders: await signedClientIpHeaders(),
    },
    bodyRefreshResponseSchema,
  );

  if (!result.ok) return result;

  const tokens: SessionTokens = {
    accessToken: result.data.accessToken,
    refreshToken: result.data.refreshToken,
  };
  await setSessionCookies(tokens);
  return ok(tokens);
}
