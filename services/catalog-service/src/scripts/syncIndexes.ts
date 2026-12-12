import { connectMongoose, disconnectMongoose } from "../lib/mongoose.js";
import logger from "../utils/logger.js";
import "../modules/shop/shop.model.js";
import "../modules/category/category.model.js";
import "../modules/product/product.model.js";
import "../modules/review/review.model.js";
import "../events/outboxEvent.model.js";
import "../events/processedEvent.model.js";
import mongoose from "mongoose";

/**
 * DB index lifecycle (production has autoIndex:false): creates every index
 * declared in the schemas and drops indexes no longer declared, via each
 * model's syncIndexes(). Run before a deploy serves traffic; review the
 * dropped-index log lines first — anything created manually in Atlas that
 * is not in a schema will be removed here.
 */
async function main(): Promise<void> {
  await connectMongoose();
  for (const model of mongoose.modelNames()) {
    const created = await mongoose.model(model).syncIndexes();
    logger.info(`syncIndexes(${model})`, { created });
  }
  await disconnectMongoose();
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.error("syncIndexes failed", { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  });
