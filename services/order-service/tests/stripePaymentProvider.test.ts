import { describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { StripePaymentProvider } from "../src/modules/payments/providers/stripePaymentProvider.js";
import { PaymentProviderError } from "../src/modules/payments/paymentProviderError.js";

function eventPayload(
  type: string,
  object: Record<string, unknown>,
  id = "evt_1",
): string {
  return JSON.stringify({
    id,
    object: "event",
    api_version: "2024-06-20",
    created: Math.floor(Date.now() / 1000),
    data: { object },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
  });
}

describe("StripePaymentProvider", () => {
  describe("webhook verification", () => {
    const stripe = new Stripe("sk_test_unit_test_key");
    const provider = new StripePaymentProvider(stripe, "whsec_test_secret");

    function signed(payload: string, secret = "whsec_test_secret"): string {
      return stripe.webhooks.generateTestHeaderString({ payload, secret });
    }

    it("verifies the raw body signature and normalizes succeeded events", () => {
      const payload = eventPayload("payment_intent.succeeded", {
        id: "pi_success",
        object: "payment_intent",
        amount: 2500,
        currency: "usd",
      });
      const result = provider.verifyWebhook(
        Buffer.from(payload),
        signed(payload),
      );

      expect(result).toEqual({
        id: "evt_1",
        rawType: "payment_intent.succeeded",
        type: "payment_intent.succeeded",
        data: {
          providerPaymentId: "pi_success",
          amountMinor: 2500,
          currency: "USD",
        },
      });
    });

    it("normalizes failed events with a provider failure reason", () => {
      const payload = eventPayload("payment_intent.payment_failed", {
        id: "pi_failed",
        object: "payment_intent",
        amount: 999,
        currency: "eur",
        last_payment_error: { decline_code: "insufficient_funds" },
      });
      const result = provider.verifyWebhook(
        Buffer.from(payload),
        signed(payload),
      );

      expect(result).toMatchObject({
        type: "payment_intent.payment_failed",
        data: {
          providerPaymentId: "pi_failed",
          amountMinor: 999,
          currency: "EUR",
          failureReason: "insufficient_funds",
        },
      });
    });

    it("normalizes canceled and unhandled events", () => {
      const canceledPayload = eventPayload("payment_intent.canceled", {
        id: "pi_canceled",
        object: "payment_intent",
      });
      const canceled = provider.verifyWebhook(
        Buffer.from(canceledPayload),
        signed(canceledPayload),
      );
      expect(canceled).toEqual({
        id: "evt_1",
        rawType: "payment_intent.canceled",
        type: "payment_intent.canceled",
        data: { providerPaymentId: "pi_canceled" },
      });

      const otherPayload = eventPayload("charge.refunded", {
        id: "ch_1",
        object: "charge",
      });
      const other = provider.verifyWebhook(
        Buffer.from(otherPayload),
        signed(otherPayload),
      );
      expect(other).toEqual({
        id: "evt_1",
        rawType: "charge.refunded",
        type: "unhandled",
      });
    });

    it("rejects tampered payloads, wrong secrets, and missing signatures", () => {
      const payload = eventPayload("payment_intent.succeeded", {
        id: "pi_success",
        object: "payment_intent",
        amount: 2500,
        currency: "usd",
      });
      const signature = signed(payload);

      expect(() =>
        provider.verifyWebhook(
          Buffer.from(payload.replace("2500", "2501")),
          signature,
        ),
      ).toThrowError(PaymentProviderError);

      try {
        provider.verifyWebhook(Buffer.from(payload), signed(payload, "wrong"));
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentProviderError);
        expect((error as PaymentProviderError).code).toBe(
          "invalid_webhook_signature",
        );
      }

      try {
        provider.verifyWebhook(Buffer.from(payload), "");
        expect.unreachable();
      } catch (error) {
        expect((error as PaymentProviderError).code).toBe(
          "missing_webhook_signature",
        );
      }
    });
  });

  describe("PaymentIntent / refund adapter", () => {
    function makeClient() {
      return {
        paymentIntents: {
          create: vi.fn(),
          retrieve: vi.fn(),
          cancel: vi.fn(),
        },
        refunds: {
          create: vi.fn(),
        },
      };
    }

    it("passes stable idempotency keys and metadata to the official SDK", async () => {
      const client = makeClient();
      const provider = new StripePaymentProvider(
        client as unknown as Stripe,
        "whsec_test",
      );

      client.paymentIntents.create.mockResolvedValue({
        id: "pi_123",
        status: "requires_payment_method",
      });
      await expect(
        provider.createPaymentIntent({
          orderId: "order-1",
          paymentId: "payment-1",
          amountMinor: 1500,
          currency: "usd",
          idempotencyKey: "pay-intent:payment-1:initial",
        }),
      ).resolves.toEqual({
        providerPaymentId: "pi_123",
        status: "requires_payment_method",
      });
      expect(client.paymentIntents.create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 1500,
          currency: "usd",
          automatic_payment_methods: { enabled: true },
          metadata: { orderId: "order-1", paymentId: "payment-1" },
        }),
        { idempotencyKey: "pay-intent:payment-1:initial" },
      );

      client.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_123",
        status: "requires_action",
        amount: 1500,
        currency: "usd",
        client_secret: "cs_test_123",
      });
      await expect(
        provider.retrievePaymentIntent("pi_123"),
      ).resolves.toEqual({
        providerPaymentId: "pi_123",
        status: "requires_action",
        amountMinor: 1500,
        currency: "USD",
        clientSecret: "cs_test_123",
      });

      client.paymentIntents.cancel.mockResolvedValue({
        id: "pi_123",
        status: "canceled",
      });
      await expect(
        provider.cancelPaymentIntent({
          providerPaymentId: "pi_123",
          idempotencyKey: "cancel:pi_123",
        }),
      ).resolves.toEqual({
        providerPaymentId: "pi_123",
        status: "canceled",
      });
      expect(client.paymentIntents.cancel).toHaveBeenCalledWith(
        "pi_123",
        {},
        { idempotencyKey: "cancel:pi_123" },
      );

      client.refunds.create.mockResolvedValue({
        id: "re_123",
        status: "succeeded",
        amount: 1500,
        currency: "usd",
      });
      await expect(
        provider.refundPayment({
          providerPaymentId: "pi_123",
          amountMinor: 1500,
          currency: "USD",
          idempotencyKey: "order:refund:admin:payment-1",
          metadata: { orderId: "order-1", reason: "ADMIN_REFUND" },
        }),
      ).resolves.toEqual({
        providerRefundId: "re_123",
        status: "succeeded",
        amountMinor: 1500,
        currency: "USD",
      });
      expect(client.refunds.create).toHaveBeenCalledWith(
        {
          payment_intent: "pi_123",
          amount: 1500,
          metadata: { orderId: "order-1", reason: "ADMIN_REFUND" },
        },
        { idempotencyKey: "order:refund:admin:payment-1" },
      );
    });

    it("normalizes provider failures without leaking raw provider messages", async () => {
      const client = makeClient();
      const provider = new StripePaymentProvider(
        client as unknown as Stripe,
        "whsec_test",
      );

      client.paymentIntents.create.mockRejectedValue({
        type: "StripeConnectionError",
        code: "connection_error",
        message: "sensitive network detail",
      });

      try {
        await provider.createPaymentIntent({
          orderId: "order-1",
          paymentId: "payment-1",
          amountMinor: 1500,
          currency: "usd",
          idempotencyKey: "key-1",
        });
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(PaymentProviderError);
        const providerError = error as PaymentProviderError;
        expect(providerError.message).toBe("Stripe request failed");
        expect(providerError.message).not.toContain("sensitive");
        expect(providerError.retryable).toBe(true);
        expect(providerError.code).toBe("connection_error");
      }
    });
  });
});
