import {
  createProxyMiddleware,
  type RequestHandler,
} from "http-proxy-middleware";
import type { Request, Response } from "express";
import type { Application } from "express";
import type { IncomingMessage } from "http";
import { ServerResponse } from "http";
import type { Socket } from "net";
import config from "../config/index.js";
import { logger } from "../utils/logger.js";
import {
  createResolveClientIp,
  trustedClientIpHeaders,
} from "../utils/clientIp.js";
import { ServiceUnavailableError } from "@nexus/errors";
import { blockInternalOnlyPaths } from "./internalOnly.js";

const AUTH_COOKIE_PATTERN =
  /(?:^|;\s*)(?:customer|seller|admin)_(?:access|refresh)=/;
const SESSION_ROUTE_PATTERN =
  /\/(?:login|register|refresh-token|logout|forgot-password|reset-password|restore|verify-email|email\/verify|email\/resend)(?:\/|\?|$)/;

/** Auth responses and responses carrying session credentials must never cache. */
function requiresNoStore(req: IncomingMessage, proxyRes: IncomingMessage): boolean {
  const expressReq = req as Request;
  const url = expressReq.originalUrl ?? req.url ?? "";
  if (url.startsWith("/identity-service/")) return true;
  if (proxyRes.headers["set-cookie"]) return true;
  if (req.headers.authorization) return true;
  const cookie = req.headers.cookie;
  if (typeof cookie === "string" && AUTH_COOKIE_PATTERN.test(cookie)) {
    return true;
  }
  return SESSION_ROUTE_PATTERN.test(url);
}

const buildProxy = (serviceUrl: string): RequestHandler =>
  createProxyMiddleware({
    target: serviceUrl,
    changeOrigin: true,

    on: {
      proxyReq: (proxyReq, req: IncomingMessage) => {
        const expressReq = req as Request;

        proxyReq.setHeader(
          "X-Request-ID",
          (expressReq.headers["x-request-id"] ||
            expressReq.requestId) as string,
        );
        // Identity-service rate limits read X-Forwarded-For. Always overwrite
        // it with the gateway-resolved single canonical client IP, and strip
        // the signing headers from the upstream request.
        proxyReq.setHeader(
          "X-Forwarded-For",
          expressReq.clientIp || "",
        );
        for (const header of trustedClientIpHeaders) {
          proxyReq.removeHeader(header);
        }

        logger.debug(
          `→ Proxying ${expressReq.method} ${expressReq.originalUrl} → ${serviceUrl}${expressReq.url}`,
        );
      },

      proxyRes: (proxyRes, req: IncomingMessage) => {
        const expressReq = req as Request;

        if (requiresNoStore(req, proxyRes)) {
          proxyRes.headers["cache-control"] = "no-store";
        }

        logger.info("← Proxy response", {
          requestId: expressReq.headers["x-request-id"],
          path: expressReq.originalUrl,
          statusCode: proxyRes.statusCode,
        });
      },

      error: (
        err: Error,
        _req: IncomingMessage,
        res: ServerResponse | Socket,
      ) => {
        logger.error("Proxy error", { message: err.message });

        if (res instanceof ServerResponse) {
          const response = res as Response;
          const error = new ServiceUnavailableError();

          response.status(error.statusCode || 503).json({
            success: false,
            message: error.message,
          });
        }
      },
    },
  });

export const registerProxies = (app: Application): void => {
  // Resolve the canonical client IP before any limiter or proxy consumes it.
  app.use(
    createResolveClientIp({
      hmac_secret: config.client_ip.hmac_secret,
      max_skew_ms: config.client_ip.max_skew_ms,
    }),
  );

  app.use(
    "/identity-service",
    blockInternalOnlyPaths,
    buildProxy(config.identity_service_url!),
  );
  app.use(
    "/catalog-service",
    blockInternalOnlyPaths,
    buildProxy(config.catalog_service_url!),
  );
  app.use(
    "/order-service",
    blockInternalOnlyPaths,
    buildProxy(config.order_service_url!),
  );
};
