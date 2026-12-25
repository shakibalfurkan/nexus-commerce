import type { RequestHandler } from "express";
import { BadRequestError } from "@nexus/errors";
import {
  getClientSurface,
  type IClientSurfaceConfig,
  type TClientSurface,
} from "../config/clientSurfaces.js";

/**
 * Resolves the `X-Client-Type` header to its surface settings. A missing or
 * unrecognized header is rejected identically everywhere so a surface can
 * never silently fall back to another app's token delivery or link origin.
 */
/**
 * Derives the surface from the matched route. Client-supplied headers never
 * select cookie names or token delivery.
 */
export function attachClientSurface(surface: TClientSurface): RequestHandler {
  return (req, _res, next) => {
    req.clientSurface = surface;
    next();
  };
}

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
