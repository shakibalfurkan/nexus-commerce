import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProductSnapshots: vi.fn(),
  ensureAndLock: vi.fn(),
  findByProductId: vi.fn(),
  findByProductIds: vi.fn(),
  listBySeller: vi.fn(),
  updateStock: vi.fn(),
  decrementStock: vi.fn(),
  incrementStock: vi.fn(),
  sumActiveReservations: vi.fn(),
  sumActiveReservationsForProduct: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("../src/lib/catalogClient.js", () => ({
  CatalogClient: {
    getProductSnapshots: mocks.getProductSnapshots,
  },
}));

vi.mock("../src/repositories/inventory.js", () => ({
  ensureAndLock: mocks.ensureAndLock,
  findByProductId: mocks.findByProductId,
  findByProductIds: mocks.findByProductIds,
  listBySeller: mocks.listBySeller,
  updateStock: mocks.updateStock,
  decrementStock: mocks.decrementStock,
  incrementStock: mocks.incrementStock,
}));

vi.mock("../src/repositories/orderItem.js", () => ({
  sumActiveReservations: mocks.sumActiveReservations,
  sumActiveReservationsForProduct: mocks.sumActiveReservationsForProduct,
}));

vi.mock("../src/lib/prisma.js", () => ({
  prisma: { $transaction: mocks.transaction },
}));

import { InventoryService } from "../src/modules/inventory/inventory.service.js";

const SELLER_ID = "11111111-1111-4111-8111-111111111111";
const PRODUCT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const TX = { __fakeTx: true };
const NOW = new Date("2026-12-20T12:00:00.000Z");

const productSnapshot = {
  productId: PRODUCT_ID,
  title: "Product",
  slug: "product",
  priceAmountMinor: 1000,
  priceCurrency: "USD",
  firstImage: null,
  shopId: "bbbbbbbbbbbbbbbbbbbbbbbb",
  sellerId: SELLER_ID,
  categoryId: "cccccccccccccccccccccccc",
  status: "ACTIVE",
  ratingAvg: 0,
  ratingCount: 0,
  version: 1,
  shopStatus: "ACTIVE",
  shopAccountHidden: false,
};

function inventoryRow(overrides: Record<string, unknown> = {}) {
  return {
    productId: PRODUCT_ID,
    sellerId: SELLER_ID,
    stockOnHand: 10,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("InventoryService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (cb: (tx: unknown) => unknown) =>
      cb(TX),
    );
    mocks.getProductSnapshots.mockResolvedValue({
      items: [productSnapshot],
      missingIds: [],
    });
    mocks.sumActiveReservationsForProduct.mockResolvedValue(0);
  });

  it("rejects lowering stockOnHand below active reservations with 409 STOCK_BELOW_RESERVED", async () => {
    mocks.ensureAndLock.mockResolvedValue(inventoryRow({ stockOnHand: 5 }));
    mocks.sumActiveReservationsForProduct.mockResolvedValue(4);

    await expect(
      InventoryService.setSellerStock(SELLER_ID, PRODUCT_ID, 3),
    ).rejects.toMatchObject({
      statusCode: 409,
      field: "STOCK_BELOW_RESERVED",
    });

    expect(mocks.ensureAndLock).toHaveBeenCalledWith(
      TX,
      PRODUCT_ID,
      SELLER_ID,
    );
    expect(mocks.sumActiveReservationsForProduct).toHaveBeenCalledWith(
      PRODUCT_ID,
      expect.any(Date),
      TX,
    );
    expect(mocks.updateStock).not.toHaveBeenCalled();
  });

  it("updates absolute stock and returns reserved/available counts", async () => {
    mocks.ensureAndLock.mockResolvedValue(inventoryRow({ stockOnHand: 5 }));
    mocks.sumActiveReservationsForProduct.mockResolvedValue(4);
    mocks.updateStock.mockResolvedValue(
      inventoryRow({ stockOnHand: 12, version: 2 }),
    );

    await expect(
      InventoryService.setSellerStock(SELLER_ID, PRODUCT_ID, 12),
    ).resolves.toMatchObject({
      productId: PRODUCT_ID,
      sellerId: SELLER_ID,
      stockOnHand: 12,
      reserved: 4,
      available: 8,
      version: 2,
    });
    expect(mocks.updateStock).toHaveBeenCalledWith(TX, PRODUCT_ID, 12);
  });

  it("fails with 404 for foreign or missing catalog products without touching inventory", async () => {
    mocks.getProductSnapshots.mockResolvedValue({
      items: [{ ...productSnapshot, sellerId: "someone-else" }],
      missingIds: [],
    });

    await expect(
      InventoryService.setSellerStock(SELLER_ID, PRODUCT_ID, 10),
    ).rejects.toMatchObject({ statusCode: 404, field: "productId" });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.updateStock).not.toHaveBeenCalled();
  });

  it("synthesizes a zero-stock DTO when no inventory row exists yet", async () => {
    mocks.findByProductId.mockResolvedValue(null);
    mocks.sumActiveReservationsForProduct.mockResolvedValue(0);

    await expect(
      InventoryService.getSellerInventoryItem(SELLER_ID, PRODUCT_ID),
    ).resolves.toEqual({
      productId: PRODUCT_ID,
      sellerId: SELLER_ID,
      stockOnHand: 0,
      reserved: 0,
      available: 0,
      version: 0,
      createdAt: null,
      updatedAt: null,
    });
  });

  it("includes derived reservations in the seller inventory list", async () => {
    mocks.listBySeller.mockResolvedValue({
      data: [inventoryRow({ stockOnHand: 6 })],
      hasMore: false,
      nextCursor: null,
    });
    mocks.sumActiveReservations.mockResolvedValue(
      new Map([[PRODUCT_ID, 2]]),
    );

    const result = await InventoryService.listSellerInventory(SELLER_ID, {
      limit: 20,
    });

    expect(result.data).toEqual([
      expect.objectContaining({
        stockOnHand: 6,
        reserved: 2,
        available: 4,
      }),
    ]);
    expect(mocks.listBySeller).toHaveBeenCalledWith({
      sellerId: SELLER_ID,
      limit: 20,
    });
  });
});
