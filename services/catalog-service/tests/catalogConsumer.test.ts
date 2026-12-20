import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";
import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { ProductModel } from "../src/modules/product/product.model.js";
import { OutboxEventModel } from "../src/events/outboxEvent.model.js";
import { ProcessedEventModel } from "../src/events/processedEvent.model.js";
import { handleCatalogEventMessage } from "../src/events/domainEventConsumer.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";
import { installIdentityMock } from "./helpers/identity.js";
import type { SubscribeMessageContext } from "@nexus/kafka";

const app = createApp();
const request = supertest(app);

let sellerId: string;
let sellerToken: string;
let adminToken: string;
let identity: ReturnType<typeof installIdentityMock>;

function ctx(key: string): SubscribeMessageContext {
  return { topic: "domain-events", partition: 0, offset: "1", key, headers: {}, traceparent: undefined };
}

function envelope(eventType: string, aggregateId: string, payload: unknown): string {
  return JSON.stringify({ eventType, aggregateId, payload });
}

async function makeShop(status: "PENDING" | "ACTIVE" = "ACTIVE") {
  const created = await request
    .post("/api/v1/sellers/shop")
    .set(bearer(sellerToken))
    .send({ name: "Consumer Shop" });
  if (status === "ACTIVE") {
    await request
      .patch(`/api/v1/admins/shops/${created.body.data.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "ACTIVE" });
  }
  return created.body.data as { id: string };
}

beforeAll(async () => {
  await connectTestDb();
  await Promise.all([
    ShopModel.createIndexes(),
    CategoryModel.createIndexes(),
    ProductModel.createIndexes(),
    OutboxEventModel.createIndexes(),
    ProcessedEventModel.createIndexes(),
  ]);
});

beforeEach(async () => {
  await clearDb();
  identity = installIdentityMock();
  sellerId = uuidv4();
  sellerToken = mintToken("SELLER", sellerId);
  adminToken = mintToken("ADMIN", uuidv4());
});

afterEach(() => {
  identity.restore();
});

afterAll(async () => {
  await disconnectTestDb();
});

describe("domain-event consumer", () => {
  it("user.suspended hides via accountHidden without overwriting moderation status; reinstated reveals it", async () => {
    await makeShop("ACTIVE");

    const key = uuidv4();
    const suspended = envelope("user.suspended", sellerId, {
      userId: sellerId,
      email: "seller@test.local",
      suspendedAt: new Date().toISOString(),
      suspensionReason: "Abuse",
    });
    await handleCatalogEventMessage(suspended, ctx(key));
    let shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("ACTIVE");
    expect(shop!.accountHidden).toBe(true);
    expect((await request.get("/api/v1/shops/consumer-shop")).status).toBe(404);

    // Duplicate delivery (same Kafka key) must not double-apply.
    await handleCatalogEventMessage(suspended, ctx(key));
    shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.accountHidden).toBe(true);
    expect(await ProcessedEventModel.countDocuments({ eventId: key })).toBe(1);

    await handleCatalogEventMessage(
      envelope("user.reinstated", sellerId, { userId: sellerId, email: "seller@test.local" }),
      ctx(uuidv4()),
    );
    shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("ACTIVE");
    expect(shop!.accountHidden).toBe(false);
    expect((await request.get("/api/v1/shops/consumer-shop")).status).toBe(200);
  });

  it("user.deleted hides an active shop and its products; user.restored reveals them again", async () => {
    const shop = await makeShop("ACTIVE");
    const cat = await request
      .post("/api/v1/admins/categories")
      .set(bearer(adminToken))
      .send({ name: "Hidden Cat" });
    const product = await request
      .post("/api/v1/sellers/products")
      .set(bearer(sellerToken))
      .send({
        title: "Hidden Product",
        priceAmountMinor: 500,
        priceCurrency: "USD",
        categoryId: cat.body.data.id,
        status: "ACTIVE",
      });
    expect((await request.get("/api/v1/products/hidden-product")).status).toBe(200);

    const key = uuidv4();
    const deleted = envelope("user.deleted", sellerId, {
      userId: sellerId,
      email: "gone@test.local",
      deletedAt: new Date().toISOString(),
      deletedBy: "SELF",
    });
    await handleCatalogEventMessage(deleted, ctx(key));
    let saved = await ShopModel.findById(shop.id);
    expect(saved!.status).toBe("ACTIVE");
    expect(saved!.accountHidden).toBe(true);
    expect((await request.get("/api/v1/products/hidden-product")).status).toBe(404);
    expect((await request.get("/api/v1/products")).body.data).toHaveLength(0);

    await handleCatalogEventMessage(
      envelope("user.restored", sellerId, { userId: sellerId, email: "gone@test.local" }),
      ctx(uuidv4()),
    );
    saved = await ShopModel.findById(shop.id);
    expect(saved!.accountHidden).toBe(false);
    expect((await request.get("/api/v1/products/hidden-product")).status).toBe(200);
    expect(product.body.data.id).toBeTruthy();
  });

  it("restoring an account preserves a REJECTED moderation status", async () => {
    const shop = await makeShop("PENDING");
    await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "REJECTED", reason: "Missing licence" });

    await handleCatalogEventMessage(
      envelope("user.suspended", sellerId, {
        userId: sellerId,
        email: "seller@test.local",
        suspendedAt: new Date().toISOString(),
        suspensionReason: "Chargeback fraud",
      }),
      ctx(uuidv4()),
    );
    await handleCatalogEventMessage(
      envelope("user.reinstated", sellerId, { userId: sellerId, email: "seller@test.local" }),
      ctx(uuidv4()),
    );

    const saved = await ShopModel.findById(shop.id);
    expect(saved!.status).toBe("REJECTED");
    expect(saved!.statusReason).toBe("Missing licence");
    expect(saved!.accountHidden).toBe(false);
  });

  it("ignores removed seller lifecycle events and unknown events", async () => {
    await makeShop("PENDING");
    await handleCatalogEventMessage(
      envelope("seller.approved", sellerId, { sellerId, version: 2, occurredAt: new Date().toISOString() }),
      ctx(uuidv4()),
    );
    expect(await ProcessedEventModel.countDocuments({})).toBe(0);
    const shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("PENDING");
  });

  it("malformed handled events resolve (DLQ path, no state change, no processed row)", async () => {
    await makeShop("ACTIVE");
    await handleCatalogEventMessage(
      envelope("user.deleted", sellerId, { bogus: true }),
      ctx(uuidv4()),
    );
    const shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.accountHidden).toBe(false);
    expect(shop!.status).toBe("ACTIVE");
    expect(await ProcessedEventModel.countDocuments({})).toBe(0);
  });
});
