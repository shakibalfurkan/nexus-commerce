import "server-only";
import axios from "axios";
import type { ZodType } from "zod";
import type { Result } from "@nexus/contracts";
import { CLIENT_TYPES, err, ok, parseErrorEnvelope } from "@nexus/contracts";
import { env } from "@/env";

export interface GatewayRequestOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  body?: unknown;
  accessToken?: string;
  clientIpHeaders?: Record<string, string>;
}

const gateway = axios.create({
  baseURL: env.GATEWAY_URL.replace(/\/+$/, ""),
  timeout: 15_000,
  validateStatus: () => true,
  headers: {
    Accept: "application/json",
    "X-Client-Type": CLIENT_TYPES.CUSTOMER,
  },
});

function responseData(body: unknown): unknown {
  if (typeof body !== "object" || body === null || !("data" in body)) {
    return undefined;
  }
  return (body as { data?: unknown }).data;
}

/**
 * Server-only gateway caller for customer-web. Browser cookies are never
 * forwarded; the caller supplies the access token explicitly as a Bearer token
 * and only server actions / server components invoke this function.
 */
export async function gatewayRequest<T>(
  options: GatewayRequestOptions,
  schema: ZodType<T>,
): Promise<Result<T>> {
  try {
    const response = await gateway.request({
      url: options.path,
      method: options.method,
      ...(options.body !== undefined ? { data: options.body } : {}),
      headers: {
        "X-Client-Type": CLIENT_TYPES.CUSTOMER,
        ...(options.clientIpHeaders ?? {}),
        ...(options.accessToken
          ? { Authorization: `Bearer ${options.accessToken}` }
          : {}),
      },
    });

    if (response.status < 200 || response.status >= 300) {
      return err(parseErrorEnvelope(response.status, response.data));
    }

    const parsed = schema.safeParse(responseData(response.data));
    if (!parsed.success) {
      return err({
        status: 502,
        message: "The server returned an unexpected response.",
        code: "INVALID_RESPONSE",
        fieldErrors: {},
      });
    }

    return ok(parsed.data);
  } catch {
    return err({
      status: 503,
      message: "Unable to reach the server. Please try again.",
      code: "NETWORK_ERROR",
      fieldErrors: {},
    });
  }
}
