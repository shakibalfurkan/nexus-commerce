import type { RequestHandler } from "express";
import config from "../config/index.js";
import { createVerifyInternalCall } from "@nexus/service-kit";

const verifyInternalCall: RequestHandler = createVerifyInternalCall({
  secret: config.internal_service_secret,
});

export default verifyInternalCall;
