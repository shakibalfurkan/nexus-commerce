import { NextResponse, type NextRequest } from "next/server";
import {
  API_PATHS,
  CLIENT_TYPES,
  refreshResponseSchema,
} from "@nexus/contracts";
import { env } from "@/env";
import {
  ACCESS_COOKIE,
  applySessionCookies,
  clearSessionCookiesOnResponse,
  REFRESH_COOKIE,
  type SessionTokens,
} from "@/lib/server/authCookies";
import { signedClientIpHeadersFromRequestHeaders } from "@/lib/server/clientIp";
import {
  loginPathFor,
  refreshFailureDisposition,
  shouldAttemptRefresh,
  shouldMarkMiddlewareNoStore,
  unauthenticatedResponseKind,
} from "@/lib/server/refreshPolicy";

const REFRESH_TIMEOUT_MS = 10_000;

function readResponseData(body: unknown): unknown {
  if (typeof body !== "object" || body === null || !("data" in body)) {
    return null;
  }
  return (body as { data?: unknown }).data;
}

function buildRequestCookieHeader(
  request: NextRequest,
  updates: Record<string, string | null>,
): string {
  const cookies = new Map<string, string>();
  for (const cookie of request.cookies.getAll()) {
    cookies.set(cookie.name, cookie.value);
  }
  for (const [name, value] of Object.entries(updates)) {
    if (value === null) cookies.delete(name);
    else cookies.set(name, value);
  }
  return [...cookies.entries()]
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function nextWithCookies(
  request: NextRequest,
  updates: Record<string, string | null>,
): NextResponse {
  const requestHeaders = new Headers(request.headers);
  const cookieHeader = buildRequestCookieHeader(request, updates);
  if (cookieHeader) requestHeaders.set("cookie", cookieHeader);
  else requestHeaders.delete("cookie");
  return NextResponse.next({ request: { headers: requestHeaders } });
}

interface RefreshAttempt {
  status: number | null;
  tokens: SessionTokens | null;
}

async function requestRefresh(
  request: NextRequest,
  refreshToken: string,
): Promise<RefreshAttempt> {
  try {
    const response = await fetch(
      `${env.GATEWAY_URL}${API_PATHS.customers.refresh}`,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Client-Type": CLIENT_TYPES.CUSTOMER,
          ...signedClientIpHeadersFromRequestHeaders(request.headers),
        },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
      },
    );

    if (response.status !== 200) {
      return { status: response.status, tokens: null };
    }

    const body: unknown = await response.json().catch(() => null);
    const parsed = refreshResponseSchema.safeParse(readResponseData(body));
    if (
      !parsed.success ||
      !parsed.data.accessToken ||
      !parsed.data.refreshToken
    ) {
      return { status: 502, tokens: null };
    }

    return {
      status: 200,
      tokens: {
        accessToken: parsed.data.accessToken,
        refreshToken: parsed.data.refreshToken,
      },
    };
  } catch {
    return { status: null, tokens: null };
  }
}

function unauthenticatedResponse(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const kind = unauthenticatedResponseKind(pathname);

  if (kind === "api") {
    const response = NextResponse.json(
      {
        success: false,
        message: "Your session has expired. Please sign in again.",
        errors: [],
      },
      { status: 401 },
    );
    response.headers.set("Cache-Control", "no-store");
    clearSessionCookiesOnResponse(response);
    return response;
  }

  if (kind === "continue") {
    const response = nextWithCookies(request, {
      [ACCESS_COOKIE]: null,
      [REFRESH_COOKIE]: null,
    });
    clearSessionCookiesOnResponse(response);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  const response = NextResponse.redirect(
    new URL(loginPathFor(`${pathname}${search}`), request.url),
  );
  clearSessionCookiesOnResponse(response);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export default async function proxy(
  request: NextRequest,
): Promise<NextResponse> {
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!shouldAttemptRefresh({ accessToken, refreshToken })) {
    const response = NextResponse.next();
    if (shouldMarkMiddlewareNoStore(request.nextUrl.pathname)) {
      response.headers.set("Cache-Control", "no-store");
    }
    return response;
  }

  const refresh = await requestRefresh(request, refreshToken as string);

  if (refresh.status === 200 && refresh.tokens) {
    const tokens = refresh.tokens;
    const response = nextWithCookies(request, {
      [ACCESS_COOKIE]: tokens.accessToken,
      [REFRESH_COOKIE]: tokens.refreshToken,
    });
    applySessionCookies(response, tokens);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  if (refreshFailureDisposition(refresh.status) === "clear-session") {
    return unauthenticatedResponse(request);
  }

  // 409 (grace-window race), 429, 5xx, or network failure: keep cookies and
  // let the request continue. Server Components still enforce auth via
  // /users/me; a still-valid access token continues the page seamlessly.
  // Public storefront pages stay cacheable unless the response changed cookies.
  const response = NextResponse.next();
  if (shouldMarkMiddlewareNoStore(request.nextUrl.pathname)) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)",
  ],
};
