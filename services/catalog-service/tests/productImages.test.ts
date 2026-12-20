import fs from "fs";
import path from "path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import supertest from "supertest";
import { v4 as uuidv4 } from "uuid";

const { destroySpy } = vi.hoisted(() => ({
  destroySpy: vi.fn(async (_publicId: string) => undefined),
}));

vi.mock("../src/providers/cloudinaryImageProvider.js", () => ({
  isImageStorageConfigured: true,
  imageProvider: {
    upload: async (localPath: string, folder: string) => ({
      url: `https://cdn.test/${folder}/${path.basename(localPath)}`,
      publicId: `${folder}/${path.basename(localPath)}`,
    }),
    destroy: destroySpy,
  },
}));

import { createApp } from "../src/app.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { ProductModel } from "../src/modules/product/product.model.js";
import { OutboxEventModel } from "../src/events/outboxEvent.model.js";
import { uploadsDir } from "../src/middlewares/uploadImages.js";
import { connectTestDb, clearDb, disconnectTestDb } from "./helpers/testDb.js";
import { bearer, mintToken } from "./helpers/auth.js";
import { installIdentityMock } from "./helpers/identity.js";

const app = createApp();
const request = supertest(app);

let sellerToken: string;
let adminToken: string;
let productId: string;
let identity: ReturnType<typeof installIdentityMock>;

function stagedFilesLeft(): string[] {
  try {
    return fs.readdirSync(uploadsDir);
  } catch {
    return [];
  }
}

async function waitForTempCleanup(): Promise<string[]> {
  for (let i = 0; i < 20; i++) {
    const left = stagedFilesLeft();
    if (left.length === 0) return left;
    await new Promise((r) => setTimeout(r, 50));
  }
  return stagedFilesLeft();
}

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
  destroySpy.mockClear();
  await clearDb();
  identity = installIdentityMock();
  sellerToken = mintToken("SELLER", uuidv4());
  adminToken = mintToken("ADMIN", uuidv4());
  await request.post("/api/v1/sellers/shop").set(bearer(sellerToken)).send({ name: "Image Shop" });
  const cat = await request
    .post("/api/v1/admins/categories")
    .set(bearer(adminToken))
    .send({ name: "Img Cat" });
  const product = await request
    .post("/api/v1/sellers/products")
    .set(bearer(sellerToken))
    .send({
      title: "Picture Product",
      priceAmountMinor: 100,
      priceCurrency: "USD",
      categoryId: cat.body.data.id,
      status: "DRAFT",
    });
  productId = product.body.data.id;
});

afterEach(() => {
  identity.restore();
});

afterAll(async () => {
  await disconnectTestDb();
});

const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe("multer → Cloudinary → temp cleanup", () => {
  it("uploads product images, attaches URLs, and deletes temp files", async () => {
    const res = await request
      .post(`/api/v1/sellers/products/${productId}/images`)
      .set(bearer(sellerToken))
      .attach("images", fakeJpeg, { filename: "front.jpg", contentType: "image/jpeg" })
      .attach("images", fakeJpeg, { filename: "back.jpg", contentType: "image/jpeg" });

    expect(res.status).toBe(200);
    expect(res.body.data.images).toHaveLength(2);
    expect(res.body.data.images[0]).toContain("cdn.test");
    expect(await waitForTempCleanup()).toEqual([]);
  });

  it("removes an image and destroys its Cloudinary asset after commit", async () => {
    const added = await request
      .post(`/api/v1/sellers/products/${productId}/images`)
      .set(bearer(sellerToken))
      .attach("images", fakeJpeg, { filename: "front.jpg", contentType: "image/jpeg" });
    const url = added.body.data.images[0] as string;

    const removed = await request
      .delete(`/api/v1/sellers/products/${productId}/images`)
      .set(bearer(sellerToken))
      .send({ url });
    expect(removed.status).toBe(200);
    expect(removed.body.data.images).toEqual([]);
    expect(destroySpy).toHaveBeenCalledOnce();
  });

  it("rejects non-image files and cleans up staged temps on multer error", async () => {
    const res = await request
      .post(`/api/v1/sellers/products/${productId}/images`)
      .set(bearer(sellerToken))
      .attach("images", Buffer.from("plain text"), { filename: "evil.txt", contentType: "text/plain" });
    expect(res.status).toBe(400);
    expect(await waitForTempCleanup()).toEqual([]);
  });

  it("uploads shop logo and banner", async () => {
    const logo = await request
      .post("/api/v1/sellers/shop/logo")
      .set(bearer(sellerToken))
      .attach("logo", fakeJpeg, { filename: "logo.jpg", contentType: "image/jpeg" });
    expect(logo.status).toBe(200);
    expect(logo.body.data.logo).toContain("cdn.test");

    const banner = await request
      .post("/api/v1/sellers/shop/banner")
      .set(bearer(sellerToken))
      .attach("banner", fakeJpeg, { filename: "banner.jpg", contentType: "image/jpeg" });
    expect(banner.status).toBe(200);
    expect(banner.body.data.banner).toContain("cdn.test");
    expect(await waitForTempCleanup()).toEqual([]);
  });

  it("other seller cannot upload to my product", async () => {
    const other = mintToken("SELLER", uuidv4());
    const res = await request
      .post(`/api/v1/sellers/products/${productId}/images`)
      .set(bearer(other))
      .attach("images", fakeJpeg, { filename: "x.jpg", contentType: "image/jpeg" });
    expect(res.status).toBe(404);
    expect(await waitForTempCleanup()).toEqual([]);
  });
});
