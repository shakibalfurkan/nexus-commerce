import type { RequestHandler } from "express";
import config from "../config/index.js";
import { createVerifyInternalCall } from "@nexus/service-kit";

/**
 * HMAC guard for service-to-service calls. The absolute timestamp window and
 * signature format live in `@nexus/service-kit` so every service agrees.
 */
const verifyInternalCall: RequestHandler = createVerifyInternalCall({
  secret: config.internal_service_secret,
});

export default verifyInternalCall;
