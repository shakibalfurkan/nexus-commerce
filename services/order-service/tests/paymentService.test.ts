import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceUnavailableError } from "@nexus/errors";

const mocks = vi.hoisted(() => ({
  provider: {
    name: "fake",
    createPaymentIntent: vi.fn(),
    retrievePaymentIntent: vi.fn(),
    cancelPaymentIntent: vi.fn(),
    refundPayment: vi.fn(),
    verifyWebhook: vi.fn(),
  },
  transaction: vi.fn(),
  createPending: vi.fn(),
  findByProviderPaymentId: vi.fn(),
  lockByOrderId: vi.fn(),
  findById: vi.fn(),
  swapProviderIntent: vi.fn(),
  markFailed: vi.fn(),
  markCancelled: vi.fn(),
  markSucceeded: vi.fn(),
  markRefunded: vi.fn(),
  markLateRefunded: vi.fn(),
  ledgerAppend: vi.fn(),
}));

vi.mock("../src/modules/payments/paymentProvider.js", () => ({
  getPaymentProvider: () => mocks.provider,
}));

vi.mock("../src/lib/prisma.js", () => ({
  prisma: { $transaction: mocks.transaction },
}));

vi.mock("../src/repositories/payment.js", () => ({
  createPending: mocks.createPending,
  findByProviderPaymentId: mocks.findByProviderPaymentId,
  lockByOrderId: mocks.lockByOrderId,
  findById: mocks.findById,
  swapProviderIntent: mocks.swapProviderIntent,
  markFailed: mocks.markFailed,
  markCancelled: mocks.markCancelled,
  markSucceeded: mocks.markSucceeded,
  markRefunded: mocks.markRefunded,
  markLateRefunded: mocks.markLateRefunded,
}));

vi.mock("../src/repositories/paymentLedger.js", () => ({
  append: mocks.ledgerAppend,
  findByPaymentId: vi.fn(),
}));

import { PaymentService } from "../src/modules/payments/payment.service.js";
import { PaymentProviderError } from "../src/modules/payments/paymentProviderError.js";

const ORDER_ID = "22222222-2222-4222-8222-222222222222";
const PAYMENT_ID = "33333333-3333-4333-8333-333333333333";
const TX = { __fakeTx: true };

function makePayment(overrides: Record<string, unknown> = {}) {
  return {
    id: PAYMENT_ID,
    orderId: ORDER_ID,
    userId: "44444444-4444-4444-8444-444444444444",
    amountMinor: 1500,
    currency: "USD",
    status: "PENDING",
    provider: "stripe",
    providerPaymentId: null,
    failureReason: null,
    failedAt: null,
    providerRefundId: null,
    succeededAt: null,
    refundedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ledgerEntries: [],
    ...overrides,
  } as never;
}

function retrievedIntent(overrides: Record<string, unknown> = {}) {
  return {
    providerPaymentId: "pi_1",
    status: "requires_payment_method",
    amountMinor: 1500,
    currency: "USD",
    clientSecret: "cs_test_secret",
    ...overrides,
  };
}

describe("PaymentService.preparePaymentIntent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (cb: (tx: unknown) => unknown) =>
      cb(TX),
    );
    mocks.provider.createPaymentIntent.mockResolvedValue({
      providerPaymentId: "pi_1",
      status: "requires_payment_method",
    });
    mocks.provider.retrievePaymentIntent.mockResolvedValue(retrievedIntent());
    mocks.swapProviderIntent.mockResolvedValue(1);
  });

  it("creates an initial intent with a deterministic key and never persists the client secret", async () => {
    const guard = vi.fn(async () => {});
    const result = await PaymentService.preparePaymentIntent({
      payment: makePayment(),
      orderId: ORDER_ID,
      assertOrderPayable: guard,
    });

    expect(mocks.provider.createPaymentIntent).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      amountMinor: 1500,
      currency: "USD",
      idempotencyKey: `pay-intent:${PAYMENT_ID}:initial`,
    });
    expect(mocks.provider.retrievePaymentIntent).toHaveBeenCalledWith("pi_1");
    expect(guard).toHaveBeenCalledWith(TX);
    expect(mocks.swapProviderIntent).toHaveBeenCalledWith(
      TX,
      PAYMENT_ID,
      null,
      "pi_1",
      ["PENDING", "CANCELLED"],
    );
    expect(result).toEqual({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      provider: "stripe",
      providerPaymentId: "pi_1",
      clientSecret: "cs_test_secret",
      status: "requires_payment_method",
      amountMinor: 1500,
      currency: "USD",
    });

    // The only occurrence of the client secret is the response returned to
    // the caller; DB-facing calls never receive it.
    const dbFacingCalls = JSON.stringify([
      mocks.swapProviderIntent.mock.calls,
      mocks.transaction.mock.calls.map((call) => String(call[0])),
    ]);
    expect(dbFacingCalls).not.toContain("cs_test_secret");
  });

  it("resumes an existing non-canceled intent without creating another", async () => {
    mocks.provider.retrievePaymentIntent.mockResolvedValue(
      retrievedIntent({ status: "requires_action" }),
    );

    await PaymentService.preparePaymentIntent({
      payment: makePayment({ providerPaymentId: "pi_1" }),
      orderId: ORDER_ID,
      assertOrderPayable: vi.fn(async () => {}),
    });

    expect(mocks.provider.createPaymentIntent).not.toHaveBeenCalled();
    expect(mocks.swapProviderIntent).not.toHaveBeenCalled();
    expect(mocks.provider.retrievePaymentIntent).toHaveBeenCalledWith("pi_1");
  });

  it("replaces a canceled intent with a replace key derived from the previous provider id", async () => {
    mocks.provider.retrievePaymentIntent
      .mockResolvedValueOnce(
        retrievedIntent({
          providerPaymentId: "pi_old",
          status: "canceled",
          clientSecret: null,
        }),
      )
      .mockResolvedValueOnce(
        retrievedIntent({ providerPaymentId: "pi_new", status: "requires_action" }),
      );
    mocks.provider.createPaymentIntent.mockResolvedValue({
      providerPaymentId: "pi_new",
      status: "requires_payment_method",
    });

    const result = await PaymentService.preparePaymentIntent({
      payment: makePayment({
        providerPaymentId: "pi_old",
        status: "CANCELLED",
      }),
      orderId: ORDER_ID,
      assertOrderPayable: vi.fn(async () => {}),
    });

    expect(mocks.provider.createPaymentIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: `pay-intent:${PAYMENT_ID}:replace:pi_old`,
      }),
    );
    expect(mocks.swapProviderIntent).toHaveBeenCalledWith(
      TX,
      PAYMENT_ID,
      "pi_old",
      "pi_new",
      ["PENDING", "CANCELLED"],
    );
    expect(result).toMatchObject({
      providerPaymentId: "pi_new",
      status: "requires_action",
      clientSecret: "cs_test_secret",
    });
  });

  it("converges on the persisted intent when a concurrent call wins the compare-and-set", async () => {
    mocks.swapProviderIntent.mockResolvedValue(0);
    mocks.findById.mockResolvedValue(
      makePayment({ providerPaymentId: "pi_1", status: "PENDING" }),
    );

    const result = await PaymentService.preparePaymentIntent({
      payment: makePayment(),
      orderId: ORDER_ID,
      assertOrderPayable: vi.fn(async () => {}),
    });

    expect(mocks.provider.createPaymentIntent).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      providerPaymentId: "pi_1",
      status: "requires_payment_method",
      clientSecret: "cs_test_secret",
    });
  });

  it("fails closed when Stripe returns inconsistent intent data", async () => {
    mocks.provider.retrievePaymentIntent.mockResolvedValue(
      retrievedIntent({ amountMinor: 999 }),
    );

    await expect(
      PaymentService.preparePaymentIntent({
        payment: makePayment(),
        orderId: ORDER_ID,
        assertOrderPayable: vi.fn(async () => {}),
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      field: "PAYMENT_PROVIDER_MISMATCH",
    });
    expect(mocks.swapProviderIntent).not.toHaveBeenCalled();
  });

  it("maps provider errors to a 503 without leaking provider messages", async () => {
    mocks.provider.createPaymentIntent.mockRejectedValue(
      new PaymentProviderError("Stripe request failed", {
        code: "connection_error",
        retryable: true,
      }),
    );

    try {
      await PaymentService.preparePaymentIntent({
        payment: makePayment(),
        orderId: ORDER_ID,
        assertOrderPayable: vi.fn(async () => {}),
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ServiceUnavailableError);
      expect((error as ServiceUnavailableError).field).toBe(
        "PAYMENT_PROVIDER_UNAVAILABLE",
      );
    }
    expect(mocks.swapProviderIntent).not.toHaveBeenCalled();
  });
});

describe("PaymentService.refundProviderPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates refund amount/currency returned by the provider", async () => {
    mocks.provider.refundPayment.mockResolvedValue({
      providerRefundId: "re_1",
      status: "succeeded",
      amountMinor: 1400,
      currency: "USD",
    });

    await expect(
      PaymentService.refundProviderPayment({
        providerPaymentId: "pi_1",
        amountMinor: 1500,
        currency: "USD",
        idempotencyKey: "order:refund:admin:pay1",
        metadata: { orderId: ORDER_ID, paymentId: PAYMENT_ID, reason: "ADMIN_REFUND" },
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      field: "PAYMENT_PROVIDER_MISMATCH",
    });
  });

  it("returns a matching provider refund", async () => {
    const refund = {
      providerRefundId: "re_1",
      status: "succeeded",
      amountMinor: 1500,
      currency: "USD",
    };
    mocks.provider.refundPayment.mockResolvedValue(refund);

    await expect(
      PaymentService.refundProviderPayment({
        providerPaymentId: "pi_1",
        amountMinor: 1500,
        currency: "USD",
        idempotencyKey: "order:refund:admin:pay1",
        metadata: { orderId: ORDER_ID, paymentId: PAYMENT_ID, reason: "ADMIN_REFUND" },
      }),
    ).resolves.toEqual(refund);
  });
});
