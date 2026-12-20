import express, {
  type Application,
  type Request,
  type Response,
} from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import morgan from "morgan";
import { createMorganStream } from "@nexus/logger";
import { formatUptime } from "@nexus/shared-utils";
import config from "./config/index.js";
import globalErrorHandler from "./middlewares/globalErrorHandler.js";
import notFoundHandler from "./middlewares/notFound.js";
import { requestIdMiddleware } from "./middlewares/requestId.js";
import { requireTrustedOrigin } from "./middlewares/requireTrustedOrigin.js";
import { sanitizationMiddleware } from "./middlewares/sanitize.js";
import { WebhookRoutes } from "./modules/payments/webhook.route.js";
import globalRouter from "./routes/index.js";
import logger from "./utils/logger.js";

export function createApp(): Application {
  const morganStream = createMorganStream(logger);

  const app: Application = express();

  app.use(
    helmet({
      contentSecurityPolicy:
        config.node_env === "production"
          ? {
              useDefaults: true,
              directives: {
                "default-src": ["'self'"],
                "script-src": ["'self'"],
                "style-src": ["'self'", "'unsafe-inline'"],
                "img-src": ["'self'", "data:", "https:"],
                "font-src": ["'self'", "https:", "data:"],
                "connect-src": ["'self'"],
                "frame-ancestors": ["'none'"],
                "form-action": ["'self'"],
              },
            }
          : false,
      hsts:
        config.node_env === "production"
          ? { maxAge: 31536000, includeSubDomains: true, preload: true }
          : false,
      noSniff: true,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    }),
  );

  app.use(requestIdMiddleware);
  app.use(cookieParser());

  // 1mb, not identity's 10mb: this API carries JSON only. Raw Stripe webhook
  // parsing is mounted BEFORE `express.json()` so signature verification sees
  // the exact bytes Stripe signed; sanitization never touches that route.
  app.use("/api/v1", WebhookRoutes);

  app.use(express.json({ limit: "1mb" }));
  app.use(sanitizationMiddleware);
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(requireTrustedOrigin);

  if (config.node_env === "production") {
    app.use(morgan("combined", { stream: morganStream }));
  } else {
    app.use(morgan("dev"));
  }

  app.get("/", (_req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      message: `Welcome to Nexus ${config.serviceName} API!`,
    });
  });

  // Intentionally DB-free: a health probe must never wake Neon compute.
  app.get("/health", (_req, res) => {
    res.status(200).json({
      success: true,
      message: "Service is healthy",
      timestamp: new Date().toISOString(),
      uptime: formatUptime(process.uptime()),
      service: config.serviceName,
    });
  });

  app.use("/api/v1", globalRouter);

  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}
