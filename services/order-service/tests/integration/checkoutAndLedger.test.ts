import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ORDER_TEST_DATABASE_URL = process.env.ORDER_TEST_DATABASE_URL;

const { cartStore } = vi.hoisted(() => ({
  cartStore: new Map<string, Map<string, string>>(),
}));

vi.mock("../../src/lib/redis.js", () => ({
  redis: {
    hgetall: async (key: string) =>
      Object.fromEntries(cartStore.get(key) ?? new Map<string, string>()),
    del: async (key: string) => {
      cartStore.delete(key);
      return 1;
    },
  },
  disconnectRedis: async () => {},
}));

import { OrderService } from "../../src/modules/orders/order.service.js";
import { disconnectPrisma, prisma } from "../../src/lib/prisma.js";

interface StubAccount {
  userId: string;
  emailVerifiedAt: string;
  suspendedAt: null;
  deletedAt: null;
  shippingAddress: {
    id: string;
    label: string;
    recipientName: string;
    phone: string;
    street: string;
    apartment: null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    isDefault: boolean;
  };
}

interface StubProduct {
  productId: string;
  title: string;
  slug: string;
  priceAmountMinor: number;
  priceCurrency: string;
  firstImage: null;
  shopId: string;
  sellerId: string;
  categoryId: string;
  status: string;
  ratingAvg: number;
  ratingCount: number;
  version: number;
  shopStatus: string;
  shopAccountHidden: boolean;
}

const accounts = new Map<string, StubAccount>();
const products = new Map<string, StubProduct>();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function ensureSchema(): Promise<void> {
  const client = new pg.Client({ connectionString: ORDER_TEST_DATABASE_URL });
  await client.connect();
  try {
    const existing = await client.query<{ name: string | null }>(
      "SELECT to_regclass('public.orders') AS name",
    );
    if (!existing.rows[0]?.name) {
      const migration = await readFile(
        new URL(
          "../../prisma/migrations/20261220000000_init/migration.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await client.query(migration);
    }
    const constraints = await readFile(
      new URL("../../prisma/constraints.sql", import.meta.url),
      "utf8",
    );
    await client.query(constraints);
  } finally {
    await client.end();
  }
}

function makeAccount(userId: string): StubAccount {
  return {
    userId,
    emailVerifiedAt: new Date().toISOString(),
    suspendedAt: null,
    deletedAt: null,
    shippingAddress: {
      id: crypto.randomUUID(),
      label: "Home",
      recipientName: "Integration Buyer",
      phone: "555-0100",
      street: "1 Main St",
      apartment: null,
      city: "Metropolis",
      state: "NY",
      postalCode: "10001",
      country: "US",
      isDefault: true,
    },
  };
}

function makeProduct(params: {
  productId: string;
  sellerId: string;
  shopId: string;
  categoryId: string;
}): StubProduct {
  return {
    productId: params.productId,
    title: "Last unit product",
    slug: `last-unit-${params.productId.slice(0, 8)}`,
    priceAmountMinor: 1000,
    priceCurrency: "USD",
    firstImage: null,
    shopId: params.shopId,
    sellerId: params.sellerId,
    categoryId: params.categoryId,
    status: "ACTIVE",
    ratingAvg: 0,
    ratingCount: 0,
    version: 1,
    shopStatus: "ACTIVE",
    shopAccountHidden: false,
  };
}

function parseErrorDetails(error: unknown): string {
  if (error instanceof Error) {
    const meta = (error as { meta?: unknown }).meta;
    return `${error.message} ${meta ? JSON.stringify(meta) : ""}`;
  }
  return String(error);
}

async function expectTriggerRejection(action: () => Promise<unknown>): Promise<void> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeDefined();
  expect(parseErrorDetails(caught)).toMatch(/append-only/i);
}

describe.skipIf(!ORDER_TEST_DATABASE_URL)(
  "order-service real PostgreSQL integration",
  () => {
    beforeAll(async () => {
      await ensureSchema();

      vi.stubGlobal(
        "fetch",
        async (input: string | URL | Request, init?: RequestInit) => {
          const url =
            typeof input === "string"
              ? input
              : input instanceof URL
                ? input.toString()
                : input.url;

          if (url.includes("/api/v1/internal/users/")) {
            const userId = decodeURIComponent(
              url.split("/api/v1/internal/users/")[1]!.split("/status")[0]!,
            );
            const account = accounts.get(userId);
            if (!account) {
              return jsonResponse({ success: false, message: "Not found" }, 404);
            }
            return jsonResponse({ success: true, data: account });
          }

          if (url.endsWith("/api/v1/internal/products/batch")) {
            const body = JSON.parse(String(init?.body ?? "{}")) as {
              productIds?: string[];
            };
            const items: StubProduct[] = [];
            const missingIds: string[] = [];
            for (const productId of body.productIds ?? []) {
              const product = products.get(productId);
              if (product) items.push(product);
              else missingIds.push(productId);
            }
            return jsonResponse({
              success: true,
              data: { items, missingIds },
            });
          }

          throw new Error(`Unexpected external fetch in integration test: ${url}`);
        },
      );
    });

    afterAll(async () => {
      vi.unstubAllGlobals();
      await disconnectPrisma();
    });

    it("lets exactly one of two concurrent checkouts reserve the last unit", async () => {
      const buyerA = crypto.randomUUID();
      const buyerB = crypto.randomUUID();
      const sellerId = crypto.randomUUID();
      const productId = crypto.randomBytes(12).toString("hex");
      const shopId = crypto.randomBytes(12).toString("hex");
      const categoryId = crypto.randomBytes(12).toString("hex");

      accounts.set(buyerA, makeAccount(buyerA));
      accounts.set(buyerB, makeAccount(buyerB));
      const product = makeProduct({ productId, sellerId, shopId, categoryId });
      products.set(productId, product);

      await prisma.inventoryItem.create({
        data: { productId, sellerId, stockOnHand: 1 },
      });

      for (const buyer of [buyerA, buyerB]) {
        cartStore.set(
          `order:cart:${buyer}`,
          new Map<string, string>([[productId, "1"]]),
        );
      }

      const results = await Promise.allSettled([
        OrderService.checkout({
          userId: buyerA,
          customerEmail: "buyer-a@example.com",
          idempotencyKey: crypto.randomUUID(),
          requestBody: {},
        }),
        OrderService.checkout({
          userId: buyerB,
          customerEmail: "buyer-b@example.com",
          idempotencyKey: crypto.randomUUID(),
          requestBody: {},
        }),
      ]);

      const fulfilled = results.filter(
        (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof OrderService.checkout>>> =>
          result.status === "fulfilled",
      );
      const rejected = results.filter(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]!.reason).toMatchObject({
        statusCode: 409,
        field: "INSUFFICIENT_STOCK",
      });

      const response = fulfilled[0]!.value;
      expect(response.statusCode).toBe(201);
      expect(response.body).toMatchObject({
        success: true,
        statusCode: 201,
        data: {
          status: "PENDING_PAYMENT",
          currency: "USD",
          subtotalAmountMinor: 1000,
          totalAmountMinor: 1000,
          payment: { status: "PENDING", amountMinor: 1000, currency: "USD" },
        },
      });

      const responseOrder = response.body.data as {
        id: string;
        userId: string;
        sellerOrders: Array<{ items: Array<{ productId: string; quantity: number }> }>;
      };
      expect(responseOrder.sellerOrders).toHaveLength(1);
      expect(responseOrder.sellerOrders[0]!.items).toEqual([
        expect.objectContaining({ productId, quantity: 1 }),
      ]);

      const orders = await prisma.order.findMany({
        where: { userId: { in: [buyerA, buyerB] } },
        include: { items: true, payment: true },
      });
      expect(orders).toHaveLength(1);
      expect(orders[0]!.id).toBe(responseOrder.id);
      expect(orders[0]!.items).toHaveLength(1);
      expect(orders[0]!.items[0]).toMatchObject({ productId, quantity: 1 });
      expect(orders[0]!.payment?.status).toBe("PENDING");

      // Checkout reserves derived stock, it does not decrement on-hand stock.
      const inventory = await prisma.inventoryItem.findUniqueOrThrow({
        where: { productId },
      });
      expect(inventory.stockOnHand).toBe(1);

      const activeReservation = await prisma.orderItem.aggregate({
        where: {
          productId,
          order: {
            status: "PENDING_PAYMENT",
            expiresAt: { gt: new Date() },
          },
        },
        _sum: { quantity: true },
      });
      expect(activeReservation._sum.quantity).toBe(1);

      const outbox = await prisma.outboxEvent.findMany({
        where: { aggregateId: responseOrder.id, eventType: "order.created" },
      });
      expect(outbox).toHaveLength(1);
      expect(outbox[0]!.status).toBe("PENDING");

      const idempotency = await prisma.idempotencyKey.count({
        where: { userId: { in: [buyerA, buyerB] }, scope: "CHECKOUT" },
      });
      expect(idempotency).toBe(1);

      // Only the committed checkout clears its buyer's cart.
      expect(cartStore.has(`order:cart:${responseOrder.userId}`)).toBe(false);
    });

    it("rejects UPDATE, DELETE, and TRUNCATE on the immutable payment ledger", async () => {
      const userId = crypto.randomUUID();
      const now = new Date();
      const order = await prisma.order.create({
        data: {
          orderNumber: `LEDGER-${crypto.randomUUID()}`,
          userId,
          customerEmail: "ledger@example.com",
          currency: "USD",
          subtotalAmountMinor: 1000,
          shippingAmountMinor: 0,
          totalAmountMinor: 1000,
          shippingAddress: makeAccount(userId).shippingAddress,
          expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
        },
      });
      const payment = await prisma.payment.create({
        data: {
          orderId: order.id,
          userId,
          amountMinor: 1000,
          currency: "USD",
          status: "SUCCEEDED",
          provider: "stripe",
          providerPaymentId: `pi_${crypto.randomUUID()}`,
          succeededAt: now,
        },
      });
      const entry = await prisma.paymentLedgerEntry.create({
        data: {
          paymentId: payment.id,
          orderId: order.id,
          type: "CHARGE",
          amountMinor: 1000,
          currency: "USD",
          providerReference: payment.providerPaymentId,
          idempotencyKey: `test:ledger:${crypto.randomUUID()}`,
        },
      });

      await expectTriggerRejection(() =>
        prisma.$executeRaw`UPDATE "payment_ledger_entries"
          SET "amountMinor" = 999
          WHERE "id" = ${entry.id}`,
      );
      await expectTriggerRejection(() =>
        prisma.$executeRaw`DELETE FROM "payment_ledger_entries"
          WHERE "id" = ${entry.id}`,
      );
      await expectTriggerRejection(() =>
        prisma.$executeRawUnsafe('TRUNCATE TABLE "payment_ledger_entries"'),
      );

      const unchanged = await prisma.paymentLedgerEntry.findUniqueOrThrow({
        where: { id: entry.id },
      });
      expect(unchanged.amountMinor).toBe(1000);

      // CHECK constraints from prisma/constraints.sql are active too.
      await expect(
        prisma.paymentLedgerEntry.create({
          data: {
            paymentId: payment.id,
            orderId: order.id,
            type: "REFUND",
            amountMinor: -1,
            currency: "USD",
            idempotencyKey: `test:ledger:negative:${crypto.randomUUID()}`,
          },
        }),
      ).rejects.toThrow();
    });
  },
);
