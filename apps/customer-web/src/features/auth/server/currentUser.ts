import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import {
  API_PATHS,
  userResponseSchema,
  type UserResponse,
} from "@nexus/contracts";
import { ACCESS_COOKIE } from "@/lib/server/authCookies";
import { signedClientIpHeaders } from "@/lib/server/clientIp";
import { gatewayRequest } from "@/lib/server/gateway";

/**
 * Authoritative current-user lookup. Always calls identity-service
 * `/users/me`; never decodes roles or identity from a JWT.
 */
export const getCurrentUser = cache(async (): Promise<UserResponse | null> => {
  const store = await cookies();
  const accessToken = store.get(ACCESS_COOKIE)?.value;
  if (!accessToken) return null;

  const result = await gatewayRequest(
    {
      method: "GET",
      path: API_PATHS.users.me,
      accessToken,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    userResponseSchema,
  );

  return result.ok ? result.data : null;
});
