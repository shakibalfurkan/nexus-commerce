import mongoose, { Schema, type Document } from "mongoose";
import { v4 as uuidv4 } from "uuid";

/**
 * Consumer dedup ledger (AGENTS.md: all consumers idempotent).
 * `eventId` is the Kafka message key — the producer's outbox row id — which
 * is unique per event regardless of aggregate. Claimed in the SAME Mongo
 * transaction as the handler's writes, so a duplicate delivery aborts.
 */
export interface ProcessedEventDocument extends Document<string> {
  _id: string;
  eventId: string;
  eventType: string;
  aggregateId: string;
  processedAt: Date;
}

const processedEventSchema = new Schema<ProcessedEventDocument>(
  {
    _id: { type: String, default: () => uuidv4() },
    eventId: { type: String, required: true, unique: true },
    eventType: { type: String, required: true },
    aggregateId: { type: String, required: true },
    processedAt: { type: Date, default: () => new Date(), expires: 30 * 24 * 60 * 60 },
  },
  { strict: true },
);

export const ProcessedEventModel =
  (mongoose.models.ProcessedEvent as
    | mongoose.Model<ProcessedEventDocument>
    | undefined) ??
  mongoose.model<ProcessedEventDocument>("ProcessedEvent", processedEventSchema);
