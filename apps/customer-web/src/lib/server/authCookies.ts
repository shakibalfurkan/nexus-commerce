import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  ACCESS_TTL_FALLBACK_SECONDS,
  REFRESH_COOKIE,
  REFRESH_TTL_FALLBACK_SECONDS,
  tokenCookieOptions,
  type SessionTokens,
} from "./sessionTokens";

export * from "./sessionTokens";

export async function setSessionCookies(tokens: SessionTokens): Promise<void> {
  const store = await cookies();
  store.set(
    ACCESS_COOKIE,
    tokens.accessToken,
    tokenCookieOptions(tokens.accessToken, ACCESS_TTL_FALLBACK_SECONDS),
  );
  store.set(
    REFRESH_COOKIE,
    tokens.refreshToken,
    tokenCookieOptions(tokens.refreshToken, REFRESH_TTL_FALLBACK_SECONDS),
  );
}

export async function clearSessionCookies(): Promise<void> {
  const store = await cookies();
  store.set(ACCESS_COOKIE, "", {
    ...tokenCookieOptions("", 0),
    maxAge: 0,
  });
  store.set(REFRESH_COOKIE, "", {
    ...tokenCookieOptions("", 0),
    maxAge: 0,
  });
}

export function applySessionCookies(
  response: NextResponse,
  tokens: SessionTokens,
): void {
  response.cookies.set(
    ACCESS_COOKIE,
    tokens.accessToken,
    tokenCookieOptions(tokens.accessToken, ACCESS_TTL_FALLBACK_SECONDS),
  );
  response.cookies.set(
    REFRESH_COOKIE,
    tokens.refreshToken,
    tokenCookieOptions(tokens.refreshToken, REFRESH_TTL_FALLBACK_SECONDS),
  );
}

export function clearSessionCookiesOnResponse(response: NextResponse): void {
  response.cookies.set(ACCESS_COOKIE, "", {
    ...tokenCookieOptions("", 0),
    maxAge: 0,
  });
  response.cookies.set(REFRESH_COOKIE, "", {
    ...tokenCookieOptions("", 0),
    maxAge: 0,
  });
}
