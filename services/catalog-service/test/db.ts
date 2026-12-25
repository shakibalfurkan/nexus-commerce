import { createRequire } from "node:module";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { redis } from "../src/lib/redis.js";
import { CategoryModel } from "../src/modules/category/category.model.js";
import { OutboxEventModel } from "../src/events/outboxEvent.model.js";
import { ProcessedEventModel } from "../src/events/processedEvent.model.js";
import { ProductModel } from "../src/modules/product/product.model.js";
import { ReviewModel } from "../src/modules/review/review.model.js";
import { ShopModel } from "../src/modules/shop/shop.model.js";

// The only public value this module exposes: the URI tests should use. All
// setup/teardown (replica set start/stop, mongoose connect/disconnect, index
// creation, per-test clearing) lives in this file. Vitest loads it as a setup
// file, so test files never manage database lifecycle themselves.
const require = createRequire(import.meta.url);
const pkg = require("../package.json") as {
  config?: { mongodbMemoryServer?: { version?: string } };
};

const MONGOMS_VERSION = pkg.config?.mongodbMemoryServer?.version;
if (!MONGOMS_VERSION) {
  throw new Error(
    "Missing config.mongodbMemoryServer.version in catalog-service/package.json",
  );
}

const MODELS = [
  ShopModel,
  CategoryModel,
  ProductModel,
  OutboxEventModel,
  ProcessedEventModel,
  ReviewModel,
] as const;

let replSet: MongoMemoryReplSet | null = null;

async function start(): Promise<string> {
  const external = process.env.CATALOG_TEST_MONGODB_URI;
  if (external) {
    process.env.MONGODB_URI = external;
    await mongoose.connect(external);
    // Transactions require a replica set; fail with a clear message instead
    // of a vague Mongoose transaction error halfway through a test file.
    const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
    const isReplicaSet = Boolean(hello.setName) || hello.msg === "isdbgrid";
    if (!isReplicaSet) {
      throw new Error(
        "CATALOG_TEST_MONGODB_URI must point at a MongoDB replica set (catalog tests use transactions)",
      );
    }
    return external;
  }

  replSet = await MongoMemoryReplSet.create({
    binary: { version: MONGOMS_VERSION },
    // Keep a single-node replica set: catalog tests use transactions.
    replSet: { count: 1 },
  });

  const uri = replSet.getUri("catalog-test");
  process.env.MONGODB_URI = uri;
  await mongoose.connect(uri);
  return uri;
}

export const testDbUri = await start();

async function clearDb(): Promise<void> {
  const collections = await mongoose.connection.db!.listCollections().toArray();
  for (const { name } of collections) {
    if (!name.startsWith("system.")) {
      await mongoose.connection.db!.collection(name).deleteMany({});
    }
  }
}

/**
 * Tests share the development Redis, whose sliding-window keys would otherwise
 * leak one file's request counts into the next (create-shop allows 5/hour).
 * Reset only this service's rate-limit keys; the limiter fails open if Redis
 * is unavailable, in which case there is nothing to reset.
 */
async function resetRateLimits(): Promise<void> {
  if (!redis) return;
  try {
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(
        cursor,
        "MATCH",
        "catalog:rl:*",
        "COUNT",
        100,
      );
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch {
    // Rate limiting fails open when Redis is unavailable; nothing to reset.
  }
}

beforeAll(async () => {
  await Promise.all(MODELS.map((model) => model.createIndexes()));
});

beforeEach(async () => {
  await resetRateLimits();
  await clearDb();
});

afterAll(async () => {
  try {
    await mongoose.disconnect();
  } finally {
    if (replSet) {
      await replSet.stop();
      replSet = null;
    }
  }
});
