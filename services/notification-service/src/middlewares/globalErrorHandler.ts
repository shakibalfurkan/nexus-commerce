import type { ErrorRequestHandler } from "express";
import config from "../config/index.js";
import logger from "../utils/logger.js";
import { createGlobalErrorHandler } from "@nexus/service-kit";

const globalErrorHandler: ErrorRequestHandler =
  createGlobalErrorHandler({
    nodeEnv: config.node_env,
    logger,
    logClientIp: true,
  });

export default globalErrorHandler;
