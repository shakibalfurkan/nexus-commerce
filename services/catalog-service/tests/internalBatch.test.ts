import crypto from "crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";
import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { ProductModel } from "../src/modules/product/product.model.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";
import { installIdentityMock } from "./helpers/identity.js";

const app = createApp();
const request = supertest(app);
const SECRET = "test-internal-secret";
const PATH = "/api/v1/internal/products/batch";

let sellerToken: string;
let adminToken: string;
let productId: string;
let draftId: string;
let identity: ReturnType<typeof installIdentityMock>;

function sign(body: unknown, timestamp = Date.now(), path = PATH) {
  const payload = `POST:${path}:${timestamp}:${JSON.stringify(body)}`;
  const signature = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  return {
    "x-internal-signature": signature,
    "x-internal-timestamp": String(timestamp),
    "Content-Type": "application/json",
  };
}

beforeAll(async () => {
  await connectTestDb();
  await Promise.all([
    ShopModel.createIndexes(),
    CategoryModel.createIndexes(),
    ProductModel.createIndexes(),
  ]);
});

beforeEach(async () => {
  await clearDb();
  identity = installIdentityMock();
  sellerToken = mintToken("SELLER", uuidv4());
  adminToken = mintToken("ADMIN", uuidv4());
  await request.post("/api/v1/sellers/shop").set(bearer(sellerToken)).send({ name: "Batch Shop" });
  const cat = await request
    .post("/api/v1/admins/categories")
    .set(bearer(adminToken))
    .send({ name: "Batch Cat" });
  const live = await request
    .post("/api/v1/sellers/products")
    .set(bearer(sellerToken))
    .send({
      title: "Batch Live",
      priceAmountMinor: 777,
      priceCurrency: "USD",
      categoryId: cat.body.data.id,
      status: "ACTIVE",
      images: ["https://example.com/a.jpg"],
    });
  productId = live.body.data.id;
  const draft = await request
    .post("/api/v1/sellers/products")
    .set(bearer(sellerToken))
    .send({
      title: "Batch Draft",
      priceAmountMinor: 1,
      priceCurrency: "EUR",
      categoryId: cat.body.data.id,
      status: "DRAFT",
    });
  draftId = draft.body.data.id;
});

afterEach(() => {
  identity.restore();
});

afterAll(async () => {
  await disconnectTestDb();
});

describe("POST /internal/products/batch", () => {
  it("returns snapshots in request order incl. DRAFT status, dedupes, reports missing", async () => {
    const missing = "bbbbbbbbbbbbbbbbbbbbbbbb";
    const body = { productIds: [draftId, productId, draftId, missing] };
    const res = await request.post(PATH).set(sign(body)).send(JSON.stringify(body));
    expect(res.status).toBe(200);
    expect(res.body.data.items.map((i: { productId: string }) => i.productId)).toEqual([draftId, productId]);
    expect(res.body.data.items[0].status).toBe("DRAFT");
    expect(res.body.data.items[1]).toMatchObject({
      priceAmountMinor: 777,
      priceCurrency: "USD",
      firstImage: "https://example.com/a.jpg",
      status: "ACTIVE",
      shopStatus: "PENDING",
      shopAccountHidden: false,
    });
    expect(res.body.data.missingIds).toEqual([missing]);
  });

  it("rejects missing headers, tampered signature, expired and FUTURE timestamps", async () => {
    const body = { productIds: [productId] };

    const noHeaders = await request.post(PATH).send(body);
    expect(noHeaders.status).toBe(401);

    const tampered = await request
      .post(PATH)
      .set({ ...sign(body), "x-internal-signature": "deadbeef" })
      .send(JSON.stringify(body));
    expect(tampered.status).toBe(401);

    const expired = await request
      .post(PATH)
      .set(sign(body, Date.now() - 10 * 60 * 1000))
      .send(JSON.stringify(body));
    expect(expired.status).toBe(401);

    const future = await request
      .post(PATH)
      .set(sign(body, Date.now() + 10 * 60 * 1000))
      .send(JSON.stringify(body));
    expect(future.status).toBe(401);
  });

  it("rejects >100 ids and malformed ids (signed correctly, Zod fails)", async () => {
    const many = { productIds: Array.from({ length: 101 }, () => productId) };
    const res = await request.post(PATH).set(sign(many)).send(JSON.stringify(many));
    expect(res.status).toBe(400);

    const bad = { productIds: ["not-an-object-id"] };
    const res2 = await request.post(PATH).set(sign(bad)).send(JSON.stringify(bad));
    expect(res2.status).toBe(400);
  });
});
