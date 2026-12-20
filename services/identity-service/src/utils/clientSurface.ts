import { BadRequestError } from "@nexus/errors";
import {
  getClientSurface,
  type IClientSurfaceConfig,
} from "../config/clientSurfaces.js";

/**
 * Resolves the `X-Client-Type` header to its surface settings. A missing or
 * unrecognized header is rejected identically everywhere so a surface can
 * never silently fall back to another app's token delivery or link origin.
 */
export function requireClientSurface(
  clientType: string | undefined,
): IClientSurfaceConfig {
  const surface = getClientSurface(clientType);

  if (!surface) {
    throw new BadRequestError(
      "Invalid or unrecognized X-Client-Type",
      "CLIENT_TYPE_MISMATCH",
    );
  }

  return surface;
}
