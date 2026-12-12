import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

/**
 * Test database: prefers an externally provided replica-set URI
 * (CATALOG_TEST_MONGODB_URI — e.g. a local podman/docker mongo started with
 * --replSet, needed where the memory-server mongod binary cannot load its
 * OpenSSL libs); otherwise spins a single-node in-memory replica set, which
 * tests need because transactions require a replica set.
 */
let replSet: MongoMemoryReplSet | null = null;

export async function connectTestDb(): Promise<void> {
  const external = process.env.CATALOG_TEST_MONGODB_URI;
  if (external) {
    await mongoose.connect(external);
    return;
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri("catalog-test"));
}

export async function clearDb(): Promise<void> {
  const collections = await mongoose.connection.db!.listCollections().toArray();
  for (const { name } of collections) {
    if (!name.startsWith("system.")) {
      await mongoose.connection.db!.collection(name).deleteMany({});
    }
  }
}

export async function disconnectTestDb(): Promise<void> {
  await mongoose.disconnect();
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}
