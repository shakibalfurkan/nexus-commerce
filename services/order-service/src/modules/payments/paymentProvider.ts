import config from "../../config/index.js";
import { stripe, stripeWebhookSecret } from "../../lib/stripe.js";
import type { PaymentProvider } from "./payment.interface.js";
import { StripePaymentProvider } from "./providers/stripePaymentProvider.js";

let defaultInstance: PaymentProvider | null = null;
let testOverride: PaymentProvider | null = null;

/** Runtime provider is always Stripe test mode. */
export function getPaymentProvider(): PaymentProvider {
  if (testOverride) return testOverride;
  if (!defaultInstance) {
    defaultInstance = new StripePaymentProvider(stripe, stripeWebhookSecret);
  }
  return defaultInstance;
}

/**
 * Unit/integration tests inject a fake provider through the PaymentProvider
 * interface instead of calling Stripe. Guarded so production can never swap
 * the provider.
 */
export function setPaymentProviderForTesting(
  provider: PaymentProvider | null,
): void {
  if (config.node_env !== "test") {
    throw new Error(
      "setPaymentProviderForTesting is only available when NODE_ENV=test",
    );
  }
  testOverride = provider;
}
