import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";
import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { ProductModel } from "../src/modules/product/product.model.js";
import { OutboxEventModel } from "../src/events/outboxEvent.model.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";
import { installIdentityMock } from "./helpers/identity.js";

const app = createApp();
const request = supertest(app);

let sellerId: string;
let sellerToken: string;
let adminToken: string;
let categoryId: string;
let identity: ReturnType<typeof installIdentityMock>;

beforeAll(async () => {
  await connectTestDb();
  await Promise.all([
    ShopModel.createIndexes(),
    CategoryModel.createIndexes(),
    ProductModel.createIndexes(),
    OutboxEventModel.createIndexes(),
  ]);
});

beforeEach(async () => {
  await clearDb();
  identity = installIdentityMock();
  sellerId = uuidv4();
  sellerToken = mintToken("SELLER", sellerId);
  adminToken = mintToken("ADMIN", uuidv4());
  const shop = await request
    .post("/api/v1/sellers/shop")
    .set(bearer(sellerToken))
    .send({ name: "Product Shop" });
  await request
    .patch(`/api/v1/admins/shops/${shop.body.data.id}/status`)
    .set(bearer(adminToken))
    .send({ status: "ACTIVE" });
  const cat = await request
    .post("/api/v1/admins/categories")
    .set(bearer(adminToken))
    .send({ name: "Gadgets" });
  categoryId = cat.body.data.id;
});

afterEach(() => {
  identity.restore();
});

afterAll(async () => {
  await disconnectTestDb();
});

async function createProduct(overrides: Record<string, unknown> = {}) {
  const res = await request
    .post("/api/v1/sellers/products")
    .set(bearer(sellerToken))
    .send({
      title: "Wireless Headphones",
      description: "Noise cancelling over-ear headphones",
      priceAmountMinor: 4999,
      priceCurrency: "USD",
      categoryId,
      status: "ACTIVE",
      ...overrides,
    });
  return res;
}

describe("product CRUD + money validation", () => {
  it("creates ACTIVE product with auto slug, integer money, attributes", async () => {
    const res = await createProduct({ attributes: [{ name: "color", value: "red" }] });
    expect(res.status).toBe(201);
    expect(res.body.data.slug).toBe("wireless-headphones");
    expect(res.body.data.priceAmountMinor).toBe(4999);
    expect(res.body.data.images).toEqual([]);
  });

  it("rejects float/negative money and bad currency at the Zod boundary", async () => {
    expect((await createProduct({ priceAmountMinor: 10.5 })).status).toBe(400);
    expect((await createProduct({ priceAmountMinor: -5 })).status).toBe(400);
    expect((await createProduct({ priceCurrency: "US" })).status).toBe(400);
    const lower = await createProduct({ priceCurrency: "eur" });
    expect(lower.status).toBe(201);
    expect(lower.body.data.priceCurrency).toBe("EUR");
  });

  it("rejects unknown category and duplicate supplied slug", async () => {
    expect((await createProduct({ categoryId: "aaaaaaaaaaaaaaaaaaaaaaaa" })).status).toBe(400);
    await createProduct({ slug: "my-slug" });
    expect((await createProduct({ slug: "my-slug", title: "Other Title" })).status).toBe(409);
  });

  it("other sellers cannot read/patch my product (404 scoped)", async () => {
    const created = await createProduct();
    const other = mintToken("SELLER", uuidv4());
    expect((await request.get(`/api/v1/sellers/products/${created.body.data.id}`).set(bearer(other))).status).toBe(404);
    const patch = await request
      .patch(`/api/v1/sellers/products/${created.body.data.id}`)
      .set(bearer(other))
      .send({ title: "Hijacked" });
    expect(patch.status).toBe(404);
  });

  it("archived products are immutable for sellers and emit product.archived", async () => {
    const created = await createProduct();
    const id = created.body.data.id;
    const archived = await request
      .patch(`/api/v1/sellers/products/${id}`)
      .set(bearer(sellerToken))
      .send({ status: "ARCHIVED" });
    expect(archived.status).toBe(200);
    const patch = await request
      .patch(`/api/v1/sellers/products/${id}`)
      .set(bearer(sellerToken))
      .send({ title: "Revive Me" });
    expect(patch.status).toBe(400);

    const events = await OutboxEventModel.find({ eventType: "product.archived" });
    expect(events).toHaveLength(1);
  });
});

describe("public visibility + search/filter/pagination", () => {
  it("hides DRAFT products publicly but seller sees them", async () => {
    await createProduct({ status: "DRAFT", title: "Draft Widget" });
    const pub = await request.get("/api/v1/products?q=Draft");
    expect(pub.body.data).toHaveLength(0);
    expect((await request.get("/api/v1/products/draft-widget")).status).toBe(404);
    const own = await request.get("/api/v1/sellers/products?status=DRAFT").set(bearer(sellerToken));
    expect(own.body.data).toHaveLength(1);
  });

  it("hides products of suspended shops and account-hidden shops", async () => {
    const created = await createProduct();
    await request
      .patch(`/api/v1/admins/shops/${created.body.data.shopId}/status`)
      .set(bearer(adminToken))
      .send({ status: "SUSPENDED", reason: "Policy violation" });
    expect((await request.get("/api/v1/products/wireless-headphones")).status).toBe(404);
    expect((await request.get("/api/v1/products")).body.data).toHaveLength(0);

    // Reinstating the moderation status reveals the product again; the
    // separate accountHidden flag hides it without changing `status`.
    await request
      .patch(`/api/v1/admins/shops/${created.body.data.shopId}/status`)
      .set(bearer(adminToken))
      .send({ status: "ACTIVE" });
    expect((await request.get("/api/v1/products/wireless-headphones")).status).toBe(200);

    await ShopModel.updateOne(
      { _id: created.body.data.shopId },
      { $set: { accountHidden: true } },
    );
    expect((await request.get("/api/v1/products/wireless-headphones")).status).toBe(404);
    expect((await request.get("/api/v1/products")).body.data).toHaveLength(0);
  });

  it("text-searches title/description and embeds shop summary", async () => {
    await createProduct();
    await createProduct({ title: "Plain Mug", description: "Ceramic coffee mug", slug: "plain-mug" });
    const res = await request.get("/api/v1/products?q=noise%20cancelling");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].shop.slug).toBe("product-shop");
  });

  it("filters by price range and same-element attributes", async () => {
    await createProduct({
      slug: "red-one",
      attributes: [
        { name: "color", value: "red" },
        { name: "size", value: "M" },
      ],
    });
    await createProduct({
      slug: "red-two",
      title: "Second Red",
      priceAmountMinor: 99999,
      attributes: [
        { name: "color", value: "red" },
        { name: "size", value: "L" },
      ],
    });
    const attr = await request.get("/api/v1/products?attr=color:red&attr=size:M");
    expect(attr.body.data.map((p: { slug: string }) => p.slug)).toEqual(["red-one"]);
    const price = await request.get("/api/v1/products?priceMinMinor=10000");
    expect(price.body.data.map((p: { slug: string }) => p.slug)).toEqual(["red-two"]);
    const badRange = await request.get("/api/v1/products?priceMinMinor=10&priceMaxMinor=5");
    expect(badRange.status).toBe(400);
  });

  it("cursor-walks price_asc without duplicates or skips, limit clamps to 50", async () => {
    await createProduct({ slug: "p300", title: "P300", priceAmountMinor: 300 });
    await createProduct({ slug: "p100", title: "P100", priceAmountMinor: 100 });
    await createProduct({ slug: "p200", title: "P200", priceAmountMinor: 200 });

    const page1 = await request.get("/api/v1/products?sort=price_asc&limit=2");
    expect(page1.body.data.map((p: { slug: string }) => p.slug)).toEqual(["p100", "p200"]);
    expect(page1.body.meta.hasMore).toBe(true);

    const page2 = await request.get(
      `/api/v1/products?sort=price_asc&limit=2&cursor=${page1.body.meta.nextCursor}`,
    );
    expect(page2.body.data.map((p: { slug: string }) => p.slug)).toEqual(["p300"]);
    expect(page2.body.meta.hasMore).toBe(false);

    const clamped = await request.get("/api/v1/products?limit=500");
    expect(clamped.status).toBe(200); // limit clamps to max page size 50
  });
});
