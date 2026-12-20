import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findIdempotency: vi.fn(),
  getAccountStatus: vi.fn(),
  getCart: vi.fn(),
  clearCart: vi.fn(),
}));

vi.mock("../src/repositories/idempotency.js", () => ({
  findByKey: mocks.findIdempotency,
  create: vi.fn(),
}));

vi.mock("../src/lib/identityClient.js", () => ({
  IdentityClient: { getAccountStatus: mocks.getAccountStatus },
}));

vi.mock("../src/modules/cart/cart.service.js", () => ({
  CartService: {
    getCart: mocks.getCart,
    clearCart: mocks.clearCart,
  },
}));

import { OrderService } from "../src/modules/orders/order.service.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SELLER_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const SHOP_ID = "bbbbbbbbbbbbbbbbbbbbbbbb";

const shippingAddress = {
  id: "33333333-3333-4333-8333-333333333333",
  label: "Home",
  recipientName: "Test Customer",
  phone: "555-0100",
  street: "1 Main St",
  apartment: null,
  city: "Metropolis",
  state: "NY",
  postalCode: "10001",
  country: "US",
  isDefault: true,
};

function account(overrides: Record<string, unknown> = {}) {
  return {
    userId: USER_ID,
    emailVerifiedAt: new Date().toISOString(),
    suspendedAt: null,
    deletedAt: null,
    shippingAddress,
    ...overrides,
  };
}

function cartLine(overrides: Record<string, unknown> = {}) {
  return {
    productId: PRODUCT_ID,
    quantity: 1,
    available: true,
    unavailableReason: null,
    title: "Test product",
    slug: "test-product",
    firstImage: null,
    unitPriceMinor: 1500,
    currency: "USD",
    lineTotalMinor: 1500,
    shopId: SHOP_ID,
    sellerId: SELLER_ID,
    ...overrides,
  };
}

function callCheckout() {
  return OrderService.checkout({
    userId: USER_ID,
    customerEmail: "customer@example.com",
    idempotencyKey: "idempotency-key-1",
    requestBody: {},
  });
}

describe("checkout validation rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findIdempotency.mockResolvedValue(null);
    mocks.getAccountStatus.mockResolvedValue(account());
    mocks.getCart.mockResolvedValue({
      lines: [cartLine()],
      itemCount: 1,
      currency: "USD",
      subtotalAmountMinor: 1500,
    });
  });

  it("rejects buying your own product with 403 SELF_PURCHASE", async () => {
    mocks.getCart.mockResolvedValue({
      lines: [cartLine({ sellerId: USER_ID })],
      itemCount: 1,
      currency: "USD",
      subtotalAmountMinor: 1500,
    });

    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 403,
      field: "SELF_PURCHASE",
    });
  });

  it("rejects an empty cart with 400", async () => {
    mocks.getCart.mockResolvedValue({
      lines: [],
      itemCount: 0,
      currency: null,
      subtotalAmountMinor: 0,
    });

    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 400,
      field: "cart",
    });
  });

  it("rejects unavailable cart lines with 400", async () => {
    mocks.getCart.mockResolvedValue({
      lines: [
        cartLine({
          available: false,
          unavailableReason: "PRODUCT_UNAVAILABLE",
          title: null,
          slug: null,
          unitPriceMinor: null,
          currency: null,
          lineTotalMinor: null,
          shopId: null,
          sellerId: null,
        }),
      ],
      itemCount: 1,
      currency: null,
      subtotalAmountMinor: 0,
    });

    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 400,
      field: "cart",
    });
  });

  it("requires a verified account, active account, and default shipping address", async () => {
    mocks.getAccountStatus.mockResolvedValueOnce(
      account({ emailVerifiedAt: null }),
    );
    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 403,
      field: "EMAIL_NOT_VERIFIED",
    });

    mocks.getAccountStatus.mockResolvedValueOnce(
      account({ suspendedAt: new Date().toISOString() }),
    );
    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 403,
      field: "ACCOUNT_SUSPENDED",
    });

    mocks.getAccountStatus.mockResolvedValueOnce(
      account({ deletedAt: new Date().toISOString() }),
    );
    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 403,
      field: "ACCOUNT_DELETED",
    });

    mocks.getAccountStatus.mockResolvedValueOnce(
      account({ shippingAddress: null }),
    );
    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 400,
      field: "shippingAddress",
    });
  });

  it("rejects a mixed-currency cart", async () => {
    mocks.getCart.mockResolvedValue({
      lines: [
        cartLine(),
        cartLine({
          productId: "cccccccccccccccccccccccc",
          currency: "EUR",
          lineTotalMinor: 1500,
        }),
      ],
      itemCount: 2,
      currency: null,
      subtotalAmountMinor: 0,
    });

    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 400,
      field: "currency",
    });
  });

  it("replays a stored idempotent response before calling identity/catalog", async () => {
    const { hashRequestPayload } = await import("../src/utils/requestHash.js");
    mocks.findIdempotency.mockResolvedValue({
      requestHash: hashRequestPayload({}),
      statusCode: 201,
      responseBody: { success: true, statusCode: 201, data: { id: "order-1" } },
    });

    await expect(callCheckout()).resolves.toMatchObject({
      statusCode: 201,
      body: { data: { id: "order-1" } },
    });
    expect(mocks.getAccountStatus).not.toHaveBeenCalled();
    expect(mocks.getCart).not.toHaveBeenCalled();
  });

  it("rejects an idempotency key reused with a different request body", async () => {
    const { hashRequestPayload } = await import("../src/utils/requestHash.js");
    mocks.findIdempotency.mockResolvedValue({
      requestHash: hashRequestPayload({ different: true }),
      statusCode: 201,
      responseBody: { success: true },
    });

    await expect(callCheckout()).rejects.toMatchObject({
      statusCode: 409,
      field: "IDEMPOTENCY_KEY_REUSED",
    });
  });
});
