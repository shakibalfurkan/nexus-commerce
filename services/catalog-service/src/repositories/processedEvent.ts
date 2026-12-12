import type { ClientSession } from "mongoose";
import { ProcessedEventModel } from "../events/processedEvent.model.js";

/** Inserts the dedup claim inside the caller's transaction. Throws Mongo 11000 on duplicate delivery. */
export async function claimProcessed(
  eventId: string,
  eventType: string,
  aggregateId: string,
  session: ClientSession,
): Promise<void> {
  await ProcessedEventModel.create([{ eventId, eventType, aggregateId }], { session });
}
