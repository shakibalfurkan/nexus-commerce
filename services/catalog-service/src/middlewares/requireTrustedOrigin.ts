import type { RequestHandler } from "express";
import { createRequireTrustedOrigin } from "@nexus/service-kit";
import config from "../config/index.js";

/**
 * CSRF guard for cookie-authenticated, state-changing requests. Cookie-bearing
 * unsafe requests must present an Origin from a configured frontend.
 */
export const requireTrustedOrigin: RequestHandler = createRequireTrustedOrigin({
  trustedOrigins: [
    ...config.allowed_origins,
    config.customer_client_url,
    config.seller_client_url,
    config.admin_client_url,
  ],
});
