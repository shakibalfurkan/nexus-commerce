import Stripe from "stripe";
import { PaymentProviderError } from "../paymentProviderError.js";
import type {
  CancelPaymentIntentInput,
  CreatePaymentIntentInput,
  CreatedPaymentIntent,
  PaymentProvider,
  ProviderPaymentIntentStatus,
  ProviderRefund,
  ProviderWebhookEvent,
  RefundPaymentInput,
  RetrievedPaymentIntent,
} from "../payment.interface.js";

const KNOWN_INTENT_STATUSES = new Set<ProviderPaymentIntentStatus>([
  "requires_payment_method",
  "requires_confirmation",
  "requires_action",
  "processing",
  "requires_capture",
  "succeeded",
  "canceled",
]);

function normalizeStatus(status: string): ProviderPaymentIntentStatus {
  if (KNOWN_INTENT_STATUSES.has(status as ProviderPaymentIntentStatus)) {
    return status as ProviderPaymentIntentStatus;
  }
  throw new PaymentProviderError("Unsupported Stripe PaymentIntent status", {
    code: "unsupported_intent_status",
  });
}

function normalizeCurrency(currency: string): string {
  return currency.toUpperCase();
}

function toProviderError(error: unknown): PaymentProviderError {
  if (error instanceof PaymentProviderError) return error;

  const shape =
    typeof error === "object" && error !== null
      ? (error as { type?: unknown; code?: unknown; message?: unknown })
      : {};
  const type = typeof shape.type === "string" ? shape.type : "unknown";
  const code = typeof shape.code === "string" ? shape.code : type;
  const retryable =
    type === "StripeAPIError" ||
    type === "StripeConnectionError" ||
    type === "StripeRateLimitError";

  // Do not surface raw provider messages to clients; they stay in logs/cause.
  return new PaymentProviderError("Stripe request failed", {
    code: retryable ? code : type,
    retryable,
    cause: error,
  });
}

function failureReasonFromIntent(intent: Stripe.PaymentIntent): string {
  const error = intent.last_payment_error;
  const reason =
    error?.decline_code ?? error?.code ?? error?.type ?? "payment_failed";
  return String(reason).slice(0, 120) || "payment_failed";
}

/**
 * Official Stripe SDK adapter. Uses Stripe TEST MODE (enforced in config).
 * PaymentIntent client secrets are only returned from `/pay` retrieval and
 * never persisted. All mutating calls receive a stable idempotency key.
 */
export class StripePaymentProvider implements PaymentProvider {
  readonly name = "stripe";

  constructor(
    private readonly client: Stripe,
    private readonly webhookSecret: string,
  ) {}

  async createPaymentIntent(
    input: CreatePaymentIntentInput,
  ): Promise<CreatedPaymentIntent> {
    try {
      const intent = await this.client.paymentIntents.create(
        {
          amount: input.amountMinor,
          currency: input.currency.toLowerCase(),
          automatic_payment_methods: { enabled: true },
          metadata: {
            orderId: input.orderId,
            paymentId: input.paymentId,
          },
        },
        { idempotencyKey: input.idempotencyKey },
      );
      return {
        providerPaymentId: intent.id,
        status: normalizeStatus(intent.status),
      };
    } catch (error) {
      throw toProviderError(error);
    }
  }

  async retrievePaymentIntent(
    providerPaymentId: string,
  ): Promise<RetrievedPaymentIntent> {
    try {
      const intent =
        await this.client.paymentIntents.retrieve(providerPaymentId);
      return {
        providerPaymentId: intent.id,
        status: normalizeStatus(intent.status),
        amountMinor: intent.amount,
        currency: normalizeCurrency(intent.currency),
        clientSecret: intent.client_secret ?? null,
      };
    } catch (error) {
      throw toProviderError(error);
    }
  }

  async cancelPaymentIntent(
    input: CancelPaymentIntentInput,
  ): Promise<{ providerPaymentId: string; status: ProviderPaymentIntentStatus }> {
    try {
      const intent = await this.client.paymentIntents.cancel(
        input.providerPaymentId,
        {},
        { idempotencyKey: input.idempotencyKey },
      );
      return {
        providerPaymentId: intent.id,
        status: normalizeStatus(intent.status),
      };
    } catch (error) {
      throw toProviderError(error);
    }
  }

  async refundPayment(input: RefundPaymentInput): Promise<ProviderRefund> {
    try {
      const refund = await this.client.refunds.create(
        {
          payment_intent: input.providerPaymentId,
          amount: input.amountMinor,
          metadata: input.metadata,
        },
        { idempotencyKey: input.idempotencyKey },
      );
      if (refund.status !== "succeeded" && refund.status !== "pending") {
        throw new PaymentProviderError("Stripe refund did not succeed", {
          code: `refund_${refund.status ?? "unknown"}`,
        });
      }
      return {
        providerRefundId: refund.id,
        status: refund.status,
        amountMinor: refund.amount,
        currency: normalizeCurrency(refund.currency),
      };
    } catch (error) {
      throw toProviderError(error);
    }
  }

  verifyWebhook(payload: Buffer, signature: string): ProviderWebhookEvent {
    if (!signature) {
      throw new PaymentProviderError("Missing Stripe signature", {
        code: "missing_webhook_signature",
      });
    }

    let event: Stripe.Event;
    try {
      event = this.client.webhooks.constructEvent(
        payload,
        signature,
        this.webhookSecret,
      );
    } catch (error) {
      throw new PaymentProviderError("Invalid Stripe webhook signature", {
        code: "invalid_webhook_signature",
        cause: error,
      });
    }

    const base = { id: event.id, rawType: event.type };

    if (event.type === "payment_intent.succeeded") {
      const intent = event.data.object as Stripe.PaymentIntent;
      return {
        ...base,
        type: "payment_intent.succeeded",
        data: {
          providerPaymentId: intent.id,
          amountMinor: intent.amount,
          currency: normalizeCurrency(intent.currency),
        },
      };
    }

    if (event.type === "payment_intent.payment_failed") {
      const intent = event.data.object as Stripe.PaymentIntent;
      return {
        ...base,
        type: "payment_intent.payment_failed",
        data: {
          providerPaymentId: intent.id,
          amountMinor: intent.amount,
          currency: normalizeCurrency(intent.currency),
          failureReason: failureReasonFromIntent(intent),
        },
      };
    }

    if (event.type === "payment_intent.canceled") {
      const intent = event.data.object as Stripe.PaymentIntent;
      return {
        ...base,
        type: "payment_intent.canceled",
        data: { providerPaymentId: intent.id },
      };
    }

    return { ...base, type: "unhandled" };
  }
}
