import { headers as nextHeaders } from "next/headers";
import { env } from "@/env";
import {
  signedClientIpHeadersFromHeaders,
  type HeaderReader,
} from "./clientIpCore";

export * from "./clientIpCore";

export function signedClientIpHeadersFromRequestHeaders(
  sourceHeaders: HeaderReader,
): Record<string, string> {
  return signedClientIpHeadersFromHeaders(
    sourceHeaders,
    env.CLIENT_IP_HMAC_SECRET,
  );
}

/** Server Action helper: reads the current request headers and signs the IP. */
export async function signedClientIpHeaders(): Promise<Record<string, string>> {
  return signedClientIpHeadersFromRequestHeaders(await nextHeaders());
}
