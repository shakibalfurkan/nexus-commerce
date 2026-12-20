import Stripe from "stripe";
import config from "../config/index.js";

/**
 * Single official Stripe SDK client. Test mode is enforced at config load
 * (`sk_test_` / `rk_test_` only). Network retries are capped at 3 total
 * attempts (initial + 2 retries) and idempotency keys are always supplied by
 * the payment adapter, so retries cannot create duplicate intents/refunds.
 */
export const stripe = new Stripe(config.stripe.secret_key, {
  maxNetworkRetries: 2,
  timeout: 10_000,
  telemetry: false,
});

export const stripeWebhookSecret = config.stripe.webhook_secret;
