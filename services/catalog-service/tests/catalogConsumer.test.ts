import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";
import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { OutboxEventModel } from "../src/events/outboxEvent.model.js";
import { ProcessedEventModel } from "../src/events/processedEvent.model.js";
import { handleCatalogEventMessage } from "../src/events/domainEventConsumer.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";
import type { SubscribeMessageContext } from "@nexus/kafka";

const app = createApp();
const request = supertest(app);

let sellerId: string;
let sellerToken: string;

function ctx(key: string): SubscribeMessageContext {
  return { topic: "domain-events", partition: 0, offset: "1", key, headers: {}, traceparent: undefined };
}

function envelope(eventType: string, aggregateId: string, payload: unknown): string {
  return JSON.stringify({ eventType, aggregateId, payload });
}

async function makeActiveShop() {
  await request.post("/api/v1/sellers/shop").set(bearer(sellerToken)).send({ name: "Consumer Shop" });
  await request
    .patch("/api/v1/sellers/shop/status")
    .set(bearer(sellerToken))
    .send({ status: "ACTIVE" });
}

beforeAll(async () => {
  await connectTestDb();
  await Promise.all([
    ShopModel.createIndexes(),
    OutboxEventModel.createIndexes(),
    ProcessedEventModel.createIndexes(),
  ]);
});

beforeEach(async () => {
  await clearDb();
  sellerId = uuidv4();
  sellerToken = mintToken("SELLER", sellerId);
});

afterAll(async () => {
  await disconnectTestDb();
});

describe("domain-event consumer", () => {
  it("user.deleted suspends the shop; redelivery is deduped; user.restored returns to DRAFT", async () => {
    await makeActiveShop();
    const key = uuidv4();
    const raw = envelope("user.deleted", sellerId, {
      userId: sellerId,
      email: "gone@test.local",
      deletedAt: new Date().toISOString(),
      deletedBy: "SELF",
    });

    await handleCatalogEventMessage(raw, ctx(key));
    let shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("SUSPENDED");

    // Duplicate delivery (same Kafka key) must not double-apply.
    await handleCatalogEventMessage(raw, ctx(key));
    shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("SUSPENDED");
    expect(await ProcessedEventModel.countDocuments({ eventId: key })).toBe(1);

    await handleCatalogEventMessage(
      envelope("user.restored", sellerId, { userId: sellerId, email: "gone@test.local" }),
      ctx(uuidv4()),
    );
    shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("DRAFT");
  });

  it("seller lifecycle: approved activates, stale versions ignored, suspended hides", async () => {
    await request.post("/api/v1/sellers/shop").set(bearer(sellerToken)).send({ name: "Lifecycle Shop" });

    await handleCatalogEventMessage(
      envelope("seller.approved", sellerId, { sellerId, version: 2, occurredAt: new Date().toISOString() }),
      ctx(uuidv4()),
    );
    let shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("ACTIVE");

    await handleCatalogEventMessage(
      envelope("seller.suspended", sellerId, { sellerId, version: 1, occurredAt: new Date().toISOString() }),
      ctx(uuidv4()),
    );
    shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("ACTIVE"); // stale v1 ignored after v2
    expect(shop!.sellerLifecycleVersion).toBe(2);

    await handleCatalogEventMessage(
      envelope("seller.suspended", sellerId, { sellerId, version: 3, occurredAt: new Date().toISOString() }),
      ctx(uuidv4()),
    );
    shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("SUSPENDED");
  });

  it("unknown event types are ACK-skipped (no processed row, no state change)", async () => {
    await makeActiveShop();
    await handleCatalogEventMessage(
      envelope("product.created", "aaaaaaaaaaaaaaaaaaaaaaaa", { productId: "aaaaaaaaaaaaaaaaaaaaaaaa" }),
      ctx(uuidv4()),
    );
    expect(await ProcessedEventModel.countDocuments({})).toBe(0);
    const shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("ACTIVE");
  });

  it("malformed handled events resolve (DLQ path, no state change, no processed row)", async () => {
    await makeActiveShop();
    await handleCatalogEventMessage(
      envelope("user.deleted", sellerId, { bogus: true }),
      ctx(uuidv4()),
    );
    const shop = await ShopModel.findOne({ ownerId: sellerId });
    expect(shop!.status).toBe("ACTIVE");
    expect(await ProcessedEventModel.countDocuments({})).toBe(0);
  });
});
