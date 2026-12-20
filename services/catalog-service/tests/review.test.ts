import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";
import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { ProductModel } from "../src/modules/product/product.model.js";
import { ReviewModel } from "../src/modules/review/review.model.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";
import { installIdentityMock } from "./helpers/identity.js";

const app = createApp();
const request = supertest(app);

let sellerId: string;
let sellerToken: string;
let adminToken: string;
let customerToken: string;
let productId: string;
let shopId: string;
let identity: ReturnType<typeof installIdentityMock>;

beforeAll(async () => {
  await connectTestDb();
  await Promise.all([
    ShopModel.createIndexes(),
    CategoryModel.createIndexes(),
    ProductModel.createIndexes(),
    ReviewModel.createIndexes(),
  ]);
});

beforeEach(async () => {
  await clearDb();
  identity = installIdentityMock();
  sellerId = uuidv4();
  sellerToken = mintToken("SELLER", sellerId);
  adminToken = mintToken("ADMIN", uuidv4());
  customerToken = mintToken("CUSTOMER", uuidv4());
  const shopRes = await request
    .post("/api/v1/sellers/shop")
    .set(bearer(sellerToken))
    .send({ name: "Review Shop" });
  shopId = shopRes.body.data.id;
  await request
    .patch(`/api/v1/admins/shops/${shopId}/status`)
    .set(bearer(adminToken))
    .send({ status: "ACTIVE" });
  const cat = await request
    .post("/api/v1/admins/categories")
    .set(bearer(adminToken))
    .send({ name: "Review Cat" });
  const product = await request
    .post("/api/v1/sellers/products")
    .set(bearer(sellerToken))
    .send({
      title: "Reviewed Widget",
      priceAmountMinor: 1000,
      priceCurrency: "USD",
      categoryId: cat.body.data.id,
      status: "ACTIVE",
    });
  productId = product.body.data.id;
});

afterEach(() => {
  identity.restore();
});

afterAll(async () => {
  await disconnectTestDb();
});

async function putReview(token: string, rating: number, comment?: string) {
  return request
    .put(`/api/v1/customers/products/${productId}/review`)
    .set(bearer(token))
    .send({ rating, ...(comment ? { comment } : {}) });
}

async function moderate(reviewId: string, status: string) {
  return request
    .patch(`/api/v1/admins/reviews/${reviewId}/status`)
    .set(bearer(adminToken))
    .send({ status });
}

async function aggregates() {
  const product = await ProductModel.findById(productId);
  const shop = await ShopModel.findById(shopId);
  return {
    product: { avg: product!.ratingAvg, count: product!.ratingCount },
    shop: { avg: shop!.ratingAvg, count: shop!.ratingCount },
  };
}

describe("review lifecycle + aggregates", () => {
  it("new review is PENDING: invisible publicly, aggregates stay zero", async () => {
    const res = await putReview(customerToken, 5, "Great");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("PENDING");

    const pub = await request.get(`/api/v1/products/${productId}/reviews`);
    expect(pub.body.data).toHaveLength(0);
    expect(await aggregates()).toEqual({
      product: { avg: 0, count: 0 },
      shop: { avg: 0, count: 0 },
    });
  });

  it("approval applies aggregates to product AND shop; public DTO hides userId/status", async () => {
    const created = await putReview(customerToken, 5, "Great");
    const approved = await moderate(created.body.data.id, "APPROVED");
    expect(approved.status).toBe(200);
    expect(await aggregates()).toEqual({
      product: { avg: 5, count: 1 },
      shop: { avg: 5, count: 1 },
    });

    const pub = await request.get(`/api/v1/products/${productId}/reviews`);
    expect(pub.body.data).toHaveLength(1);
    expect(pub.body.data[0].userId).toBeUndefined();
    expect(pub.body.data[0].status).toBeUndefined();
  });

  it("averages multiple approved reviews and subtracts on rejection", async () => {
    const first = await putReview(customerToken, 5);
    await moderate(first.body.data.id, "APPROVED");
    const secondUser = mintToken("CUSTOMER", uuidv4());
    const second = await putReview(secondUser, 3);
    await moderate(second.body.data.id, "APPROVED");
    expect((await aggregates()).product).toEqual({ avg: 4, count: 2 });

    await moderate(first.body.data.id, "REJECTED");
    expect((await aggregates()).product).toEqual({ avg: 3, count: 1 });
  });

  it("editing an APPROVED review resets to PENDING and removes its contribution", async () => {
    const created = await putReview(customerToken, 5);
    await moderate(created.body.data.id, "APPROVED");
    expect((await aggregates()).product.count).toBe(1);

    const edited = await putReview(customerToken, 2, "Changed my mind");
    expect(edited.body.data.status).toBe("PENDING");
    expect(edited.body.data.rating).toBe(2);
    expect(await aggregates()).toEqual({
      product: { avg: 0, count: 0 },
      shop: { avg: 0, count: 0 },
    });
  });

  it("one review per (product, user): second PUT updates, never duplicates", async () => {
    await putReview(customerToken, 4);
    await putReview(customerToken, 1);
    expect(await ReviewModel.countDocuments({ productId })).toBe(1);
    const own = await request
      .get(`/api/v1/customers/reviews/${productId}`)
      .set(bearer(customerToken));
    expect(own.body.data.rating).toBe(1);
  });

  it("re-moderating to the same status is an idempotent no-op (no double count)", async () => {
    const created = await putReview(customerToken, 4);
    await moderate(created.body.data.id, "APPROVED");
    await moderate(created.body.data.id, "APPROVED");
    expect(await aggregates()).toEqual({
      product: { avg: 4, count: 1 },
      shop: { avg: 4, count: 1 },
    });
  });

  it("seller cannot review own product; invalid ratings rejected by Zod", async () => {
    const asSeller = mintToken("CUSTOMER", sellerId);
    expect((await putReview(asSeller, 5)).status).toBe(403);
    expect((await putReview(customerToken, 0)).status).toBe(400);
    expect((await putReview(customerToken, 6)).status).toBe(400);
    expect((await putReview(customerToken, 3.5)).status).toBe(400);
  });

  it("cannot review DRAFT products, admin queue filters by status", async () => {
    const draft = await request
      .post("/api/v1/sellers/products")
      .set(bearer(sellerToken))
      .send({
        title: "Draft Thing",
        priceAmountMinor: 100,
        priceCurrency: "USD",
        categoryId: (await CategoryModel.findOne({}))._id.toString(),
        status: "DRAFT",
      });
    const res = await request
      .put(`/api/v1/customers/products/${draft.body.data.id}/review`)
      .set(bearer(customerToken))
      .send({ rating: 5 });
    expect(res.status).toBe(404);

    await putReview(customerToken, 5);
    const queue = await request
      .get("/api/v1/admins/reviews?status=PENDING")
      .set(bearer(adminToken));
    expect(queue.body.data).toHaveLength(1);
    const approvedQueue = await request
      .get("/api/v1/admins/reviews?status=APPROVED")
      .set(bearer(adminToken));
    expect(approvedQueue.body.data).toHaveLength(0);
  });
});
