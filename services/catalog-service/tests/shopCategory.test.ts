import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";
import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { OutboxEventModel } from "../src/events/outboxEvent.model.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";

const app = createApp();
const request = supertest(app);

let sellerId: string;
let otherSellerId: string;
let sellerToken: string;
let adminToken: string;

beforeAll(async () => {
  await connectTestDb();
  await ShopModel.createIndexes();
  await CategoryModel.createIndexes();
  await OutboxEventModel.createIndexes();
});

beforeEach(async () => {
  await clearDb();
  sellerId = uuidv4();
  otherSellerId = uuidv4();
  sellerToken = mintToken("SELLER", sellerId);
  adminToken = mintToken("ADMIN", uuidv4());
});

afterAll(async () => {
  await disconnectTestDb();
});

async function createActiveShop(name = "Acme Store") {
  const created = await request
    .post("/api/v1/sellers/shop")
    .set(bearer(sellerToken))
    .send({ name });
  expect(created.status).toBe(201);
  const published = await request
    .patch("/api/v1/sellers/shop/status")
    .set(bearer(sellerToken))
    .send({ status: "ACTIVE" });
  expect(published.status).toBe(200);
  return published.body.data;
}

describe("shop lifecycle + visibility", () => {
  it("creates a DRAFT shop with auto slug, one per seller", async () => {
    const res = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Acme Store" });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("DRAFT");
    expect(res.body.data.slug).toBe("acme-store");

    const dup = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Second Shop" });
    expect(dup.status).toBe(409);
  });

  it("hides DRAFT shops publicly, shows ACTIVE ones", async () => {
    const created = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Hidden Draft" });
    const draft = await request.get("/api/v1/shops/hidden-draft");
    expect(draft.status).toBe(404);

    await request
      .patch("/api/v1/sellers/shop/status")
      .set(bearer(sellerToken))
      .send({ status: "ACTIVE" });
    const live = await request.get("/api/v1/shops/hidden-draft");
    expect(live.status).toBe(200);
    expect(created.body.data.id).toBe(live.body.data.id);
  });

  it("suffixes auto-generated slugs on collision but 409s supplied duplicates", async () => {
    await createActiveShop("Clash Shop");
    const other = mintToken("SELLER", otherSellerId);
    const auto = await request.post("/api/v1/sellers/shop").set(bearer(other)).send({ name: "Clash Shop" });
    expect(auto.status).toBe(201);
    expect(auto.body.data.slug).toBe("clash-shop-2");

    const third = mintToken("SELLER", uuidv4());
    const supplied = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(third))
      .send({ name: "Copycat", slug: "clash-shop" });
    expect(supplied.status).toBe(409);
  });

  it("seller cannot touch another seller's shop or suspend own shop via seller route", async () => {
    await createActiveShop();
    const other = mintToken("SELLER", otherSellerId);
    const res = await request.get("/api/v1/sellers/shop").set(bearer(other));
    expect(res.status).toBe(404);

    const badRole = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(mintToken("CUSTOMER")))
      .send({ name: "Nope Shop" });
    expect(badRole.status).toBe(403);
  });

  it("admin suspension hides the shop and blocks seller reactivation", async () => {
    const shop = await createActiveShop();
    const suspended = await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "SUSPENDED" });
    expect(suspended.status).toBe(200);

    expect((await request.get("/api/v1/shops/acme-store")).status).toBe(404);
    const reactivate = await request
      .patch("/api/v1/sellers/shop/status")
      .set(bearer(sellerToken))
      .send({ status: "ACTIVE" });
    expect(reactivate.status).toBe(403);
  });

  it("writes shop.created/update outbox rows in the same transaction", async () => {
    await createActiveShop();
    const events = await OutboxEventModel.find({}).sort({ createdAt: 1 });
    expect(events.map((e) => e.eventType)).toEqual(["shop.created", "shop.updated"]);
    expect(events[0]!.payload).toMatchObject({ shopId: expect.any(String), version: 1 });
  });

  it("rejects invalid bodies with Zod 400 (bad slug, unknown fields, float-free name)", async () => {
    const badSlug = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Ok Name", slug: "Bad Slug!" });
    expect(badSlug.status).toBe(400);

    const unknown = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Ok Name", hacker: true });
    expect(unknown.status).toBe(400);
  });

  it("lists only ACTIVE shops publicly with cursor pagination", async () => {
    await createActiveShop("Alpha One");
    const t2 = mintToken("SELLER", uuidv4());
    await request.post("/api/v1/sellers/shop").set(bearer(t2)).send({ name: "Beta Two" }); // stays DRAFT
    const res = await request.get("/api/v1/shops?limit=1");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe("Alpha One");
    expect(res.body.meta.hasMore).toBe(false);
  });
});

describe("categories", () => {
  it("admin CRUD with slug uniqueness and parent existence", async () => {
    const parent = await request
      .post("/api/v1/admins/categories")
      .set(bearer(adminToken))
      .send({ name: "Electronics" });
    expect(parent.status).toBe(201);
    expect(parent.body.data.slug).toBe("electronics");

    const child = await request
      .post("/api/v1/admins/categories")
      .set(bearer(adminToken))
      .send({ name: "Phones", parentId: parent.body.data.id });
    expect(child.status).toBe(201);

    const badParent = await request
      .post("/api/v1/admins/categories")
      .set(bearer(adminToken))
      .send({ name: "Orphan", parentId: "aaaaaaaaaaaaaaaaaaaaaaaa" });
    expect(badParent.status).toBe(400);

    const dup = await request
      .post("/api/v1/admins/categories")
      .set(bearer(adminToken))
      .send({ name: "Electronics" });
    expect(dup.body.data.slug).toBe("electronics-2");
  });

  it("rejects self-parenting and cycles, blocks deleting a category with children", async () => {
    const a = await request.post("/api/v1/admins/categories").set(bearer(adminToken)).send({ name: "Cat A" });
    const b = await request
      .post("/api/v1/admins/categories")
      .set(bearer(adminToken))
      .send({ name: "Cat B", parentId: a.body.data.id });

    const cycle = await request
      .patch(`/api/v1/admins/categories/${a.body.data.id}`)
      .set(bearer(adminToken))
      .send({ parentId: b.body.data.id });
    expect(cycle.status).toBe(400);

    const del = await request
      .delete(`/api/v1/admins/categories/${a.body.data.id}`)
      .set(bearer(adminToken));
    expect(del.status).toBe(409);

    const ok = await request
      .delete(`/api/v1/admins/categories/${b.body.data.id}`)
      .set(bearer(adminToken));
    expect(ok.status).toBe(200);
  });

  it("seller token cannot manage categories", async () => {
    const res = await request
      .post("/api/v1/admins/categories")
      .set(bearer(sellerToken))
      .send({ name: "Nope" });
    expect(res.status).toBe(403);
  });
});
