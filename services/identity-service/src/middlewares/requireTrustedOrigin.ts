import type { RequestHandler } from "express";
import { createRequireTrustedOrigin } from "@nexus/service-kit";
import config from "../config/index.js";
import {
  CLIENT_SURFACE,
  clientSurfaces,
} from "../config/clientSurfaces.js";

/**
 * CSRF guard for cookie-authenticated, state-changing requests.
 *
 * Every browser flow reaches identity through a same-origin app rewrite, so
 * cookie credentials stay first-party; the cookie alone cannot prove a request
 * came from our UI, so every unsafe method that carries an auth cookie must
 * still present an `Origin` that belongs to a known frontend. Requests
 * authenticated with a body token (the SSR storefront) never send auth cookies
 * and are unaffected.
 */
export const requireTrustedOrigin: RequestHandler = createRequireTrustedOrigin({
  trustedOrigins: [
    ...config.allowed_origins,
    clientSurfaces[CLIENT_SURFACE.CUSTOMER].clientUrl,
    clientSurfaces[CLIENT_SURFACE.SELLER].clientUrl,
    clientSurfaces[CLIENT_SURFACE.ADMIN].clientUrl,
  ],
});
