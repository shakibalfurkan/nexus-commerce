import express, { Router } from "express";
import { rateLimiter } from "../../middlewares/rateLimiter.js";
import { WebhookController } from "./webhook.controller.js";

/**
 * Mounted directly under `/api/v1` BEFORE the global `express.json()` parser so
 * the Stripe signature is verified over the exact raw request bytes. It is
 * public at the gateway (not under `/internal`), server-to-server traffic.
 */
const router: Router = Router();

router.post(
  "/payments/webhook",
  express.raw({ type: () => true, limit: "1mb" }),
  rateLimiter({
    maxRequests: 300,
    windowSeconds: 60,
    route: "stripe-webhook",
  }),
  WebhookController.handleStripeWebhook,
);

export const WebhookRoutes = router;
