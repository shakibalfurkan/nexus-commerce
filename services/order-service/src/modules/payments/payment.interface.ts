/**
 * Payment provider port. Domain/payment services depend only on this
 * interface; Stripe SDK types never leak outside the adapter. The runtime
 * adapter is Stripe (test mode); unit tests inject a mocked provider.
 */

export type ProviderPaymentIntentStatus =
  | "requires_payment_method"
  | "requires_confirmation"
  | "requires_action"
  | "processing"
  | "requires_capture"
  | "succeeded"
  | "canceled";

export interface CreatePaymentIntentInput {
  orderId: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  /** Stable provider idempotency key supplied by PaymentService. */
  idempotencyKey: string;
}

export interface CreatedPaymentIntent {
  providerPaymentId: string;
  status: ProviderPaymentIntentStatus;
}

export interface RetrievedPaymentIntent {
  providerPaymentId: string;
  status: ProviderPaymentIntentStatus;
  amountMinor: number;
  currency: string;
  /** Returned to the client by `/pay`; never stored in the database. */
  clientSecret: string | null;
}

export interface CancelPaymentIntentInput {
  providerPaymentId: string;
  idempotencyKey: string;
}

export interface RefundPaymentInput {
  providerPaymentId: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
  metadata: Record<string, string>;
}

export interface ProviderRefund {
  providerRefundId: string;
  status: "pending" | "succeeded";
  amountMinor: number;
  currency: string;
}

interface ProviderWebhookEventBase {
  id: string;
  rawType: string;
}

export type ProviderWebhookEvent =
  | (ProviderWebhookEventBase & {
      type: "payment_intent.succeeded";
      data: {
        providerPaymentId: string;
        amountMinor: number;
        currency: string;
      };
    })
  | (ProviderWebhookEventBase & {
      type: "payment_intent.payment_failed";
      data: {
        providerPaymentId: string;
        amountMinor: number;
        currency: string;
        failureReason: string;
      };
    })
  | (ProviderWebhookEventBase & {
      type: "payment_intent.canceled";
      data: {
        providerPaymentId: string;
      };
    })
  | (ProviderWebhookEventBase & {
      type: "unhandled";
    });

export interface PaymentProvider {
  readonly name: string;
  createPaymentIntent(
    input: CreatePaymentIntentInput,
  ): Promise<CreatedPaymentIntent>;
  retrievePaymentIntent(
    providerPaymentId: string,
  ): Promise<RetrievedPaymentIntent>;
  cancelPaymentIntent(
    input: CancelPaymentIntentInput,
  ): Promise<{ providerPaymentId: string; status: ProviderPaymentIntentStatus }>;
  refundPayment(input: RefundPaymentInput): Promise<ProviderRefund>;
  verifyWebhook(payload: Buffer, signature: string): ProviderWebhookEvent;
}
