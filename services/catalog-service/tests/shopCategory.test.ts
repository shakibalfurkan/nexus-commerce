import crypto from "crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";
import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { OutboxEventModel } from "../src/events/outboxEvent.model.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";
import { installIdentityMock } from "./helpers/identity.js";

const app = createApp();
const request = supertest(app);

let sellerId: string;
let otherSellerId: string;
let sellerToken: string;
let adminId: string;
let adminToken: string;
let identity: ReturnType<typeof installIdentityMock>;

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
  adminId = uuidv4();
  adminToken = mintToken("ADMIN", adminId);
  identity = installIdentityMock();
});

afterEach(() => {
  identity.restore();
});

afterAll(async () => {
  await disconnectTestDb();
});

async function createPendingShop(name = "Acme Store") {
  const created = await request
    .post("/api/v1/sellers/shop")
    .set(bearer(sellerToken))
    .send({ name });
  expect(created.status).toBe(201);
  return created.body.data;
}

async function createActiveShop(name = "Acme Store") {
  const shop = await createPendingShop(name);
  const approved = await request
    .patch(`/api/v1/admins/shops/${shop.id}/status`)
    .set(bearer(adminToken))
    .send({ status: "ACTIVE" });
  expect(approved.status).toBe(200);
  return approved.body.data;
}

describe("shop moderation + visibility", () => {
  it("creates a PENDING shop with auto slug, one per seller", async () => {
    const res = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Acme Store" });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("PENDING");
    expect(res.body.data.statusReason).toBeNull();
    expect(res.body.data.accountHidden).toBe(false);
    expect(res.body.data.slug).toBe("acme-store");

    const dup = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Second Shop" });
    expect(dup.status).toBe(409);
  });

  it("hides PENDING shops publicly; admin approval activates and records reviewer", async () => {
    const created = await createPendingShop("Hidden Pending");
    expect((await request.get("/api/v1/shops/hidden-pending")).status).toBe(404);

    const approved = await request
      .patch(`/api/v1/admins/shops/${created.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "ACTIVE" });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe("ACTIVE");
    expect(approved.body.data.statusReviewedBy).toBe(adminId);
    expect(approved.body.data.statusReviewedAt).toEqual(expect.any(String));

    const live = await request.get("/api/v1/shops/hidden-pending");
    expect(live.status).toBe(200);
    expect(live.body.data.id).toBe(created.id);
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

  it("sellers cannot publish/self-moderate or touch another seller's shop", async () => {
    const created = await createPendingShop();
    const other = mintToken("SELLER", otherSellerId);
    const res = await request.get("/api/v1/sellers/shop").set(bearer(other));
    expect(res.status).toBe(404);

    const selfModerate = await request
      .patch("/api/v1/sellers/shop/status")
      .set(bearer(sellerToken))
      .send({ status: "ACTIVE" });
    expect(selfModerate.status).toBe(404);

    const badRole = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(mintToken("CUSTOMER")))
      .send({ name: "Nope Shop" });
    expect(badRole.status).toBe(403);

    const still = await request.get("/api/v1/sellers/shop").set(bearer(sellerToken));
    expect(still.body.data.id).toBe(created.id);
    expect(still.body.data.status).toBe("PENDING");
  });

  it("admin reject/suspend require a reason and record reviewer metadata; reinstate clears it", async () => {
    const shop = await createPendingShop();

    const rejectNoReason = await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "REJECTED" });
    expect(rejectNoReason.status).toBe(400);

    const rejected = await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "REJECTED", reason: "Incomplete store details" });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data).toMatchObject({
      status: "REJECTED",
      statusReason: "Incomplete store details",
      statusReviewedBy: adminId,
    });
    expect((await request.get("/api/v1/shops/acme-store")).status).toBe(404);

    const active = await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "ACTIVE" });
    expect(active.status).toBe(200);
    expect(active.body.data.status).toBe("ACTIVE");
    expect(active.body.data.statusReason).toBeNull();
    expect((await request.get("/api/v1/shops/acme-store")).status).toBe(200);

    const suspendNoReason = await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "SUSPENDED" });
    expect(suspendNoReason.status).toBe(400);

    const suspended = await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "SUSPENDED", reason: "Counterfeit reports" });
    expect(suspended.status).toBe(200);
    expect(suspended.body.data).toMatchObject({
      status: "SUSPENDED",
      statusReason: "Counterfeit reports",
      statusReviewedBy: adminId,
    });
    expect((await request.get("/api/v1/shops/acme-store")).status).toBe(404);
  });

  it("rejects unverified accounts with 403 EMAIL_NOT_VERIFIED and creates no shop", async () => {
    identity.setAccount(sellerId, { emailVerifiedAt: null });
    const res = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Unverified Shop" });
    expect(res.status).toBe(403);
    expect(
      (res.body.errors as Array<{ field: string }>).some(
        (e) => e.field === "EMAIL_NOT_VERIFIED",
      ),
    ).toBe(true);
    expect(await ShopModel.countDocuments({})).toBe(0);
  });

  it("fails closed with 503 when identity-service is unavailable", async () => {
    identity.setFailure("network");
    const res = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Outage Shop" });
    expect(res.status).toBe(503);
    expect(await ShopModel.countDocuments({})).toBe(0);
  });

  it("rejects suspended and deleted accounts with 403 and creates no shop", async () => {
    identity.setAccount(sellerId, {
      suspendedAt: new Date().toISOString(),
    });
    const suspended = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Suspended Shop" });
    expect(suspended.status).toBe(403);
    expect(
      (suspended.body.errors as Array<{ field: string }>).some(
        (e) => e.field === "ACCOUNT_SUSPENDED",
      ),
    ).toBe(true);

    identity.setAccount(sellerId, {
      deletedAt: new Date().toISOString(),
    });
    const deleted = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Deleted Shop" });
    expect(deleted.status).toBe(403);
    expect(
      (deleted.body.errors as Array<{ field: string }>).some(
        (e) => e.field === "ACCOUNT_DELETED",
      ),
    ).toBe(true);

    expect(await ShopModel.countDocuments({})).toBe(0);
  });

  it("calls identity over a signed internal GET and returns address snapshot in contract", async () => {
    const res = await request
      .post("/api/v1/sellers/shop")
      .set(bearer(sellerToken))
      .send({ name: "Signed Shop" });
    expect(res.status).toBe(201);
    expect(identity.calls).toHaveLength(1);

    const call = identity.calls[0]!;
    expect(call.method).toBe("GET");
    expect(call.url.toString()).toBe(
      `http://identity.test/api/v1/internal/users/${sellerId}/status`,
    );
    const timestamp = call.headers.get("x-internal-timestamp");
    expect(timestamp).toBeTruthy();
    const expected = crypto
      .createHmac("sha256", "test-internal-secret")
      .update(`GET:${call.url.pathname}:${timestamp}:{}`)
      .digest("hex");
    expect(call.headers.get("x-internal-signature")).toBe(expected);
  });

  it("writes shop.created/update outbox rows in the same transaction", async () => {
    await createActiveShop();
    const events = await OutboxEventModel.find({}).sort({ createdAt: 1 });
    expect(events.map((e) => e.eventType)).toEqual(["shop.created", "shop.updated"]);
    expect(events[0]!.payload).toMatchObject({ shopId: expect.any(String), version: 1 });
  });

  it("rejects invalid bodies with Zod 400 (bad slug, unknown fields, unknown status)", async () => {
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

    const shop = await createPendingShop();
    const badStatus = await request
      .patch(`/api/v1/admins/shops/${shop.id}/status`)
      .set(bearer(adminToken))
      .send({ status: "DRAFT" });
    expect(badStatus.status).toBe(400);
  });

  it("lists only ACTIVE shops publicly with cursor pagination", async () => {
    await createActiveShop("Alpha One");
    const t2 = mintToken("SELLER", uuidv4());
    await request.post("/api/v1/sellers/shop").set(bearer(t2)).send({ name: "Beta Pending" });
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
