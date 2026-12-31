import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { API_PATHS, userResponseSchema } from "@nexus/contracts";
import { ACCESS_COOKIE } from "@/lib/server/authCookies";
import { signedClientIpHeaders } from "@/lib/server/clientIp";
import { gatewayRequest } from "@/lib/server/gateway";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
};

/**
 * Same-origin BFF read for browser code. Tokens stay in server-only httpOnly
 * cookies; the response contains only the public user DTO or an error envelope.
 */
export async function GET(): Promise<NextResponse> {
  const store = await cookies();
  const accessToken = store.get(ACCESS_COOKIE)?.value;
  if (!accessToken) {
    return NextResponse.json(
      {
        success: false,
        message: "Not authenticated",
        errors: [],
      },
      { status: 401, headers: NO_STORE },
    );
  }

  const result = await gatewayRequest(
    {
      method: "GET",
      path: API_PATHS.users.me,
      accessToken,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    userResponseSchema,
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        success: false,
        message: result.error.message,
        errors: [],
      },
      { status: result.error.status, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    { success: true, data: result.data },
    { status: 200, headers: NO_STORE },
  );
}
