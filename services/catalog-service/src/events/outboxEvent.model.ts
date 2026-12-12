import mongoose, { Schema, type Document } from "mongoose";
import { v4 as uuidv4 } from "uuid";

/**
 * Mongo mirror of identity-service's Postgres `outbox_events` table: same
 * fields, same semantics, so the shared OutboxPoller runs unchanged via the
 * adapter in mongoOutboxAdapter.ts. `_id` is a UUID string (the poller keys
 * Kafka messages by row id and consumers dedup on it).
 */
export type OutboxStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "DEAD";

export interface OutboxEventDocument extends Document<string> {
  _id: string;
  aggregateId: string;
  eventType: string;
  payload: unknown;
  traceparent: string | null;
  status: OutboxStatus;
  retryCount: number;
  maxRetries: number;
  lastError: string | null;
  lockedAt: Date | null;
  lockedBy: string | null;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const outboxEventSchema = new Schema<OutboxEventDocument>(
  {
    _id: { type: String, default: () => uuidv4() },
    aggregateId: { type: String, required: true },
    eventType: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    traceparent: { type: String, default: null },
    status: {
      type: String,
      enum: ["PENDING", "PROCESSING", "COMPLETED", "DEAD"],
      default: "PENDING",
    },
    retryCount: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 5 },
    lastError: { type: String, default: null },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: String, default: null },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true },
);

outboxEventSchema.index(
  { status: 1, lockedAt: 1, createdAt: 1 },
  { name: "idx_outbox_polling" },
);

export const OutboxEventModel =
  (mongoose.models.OutboxEvent as
    | mongoose.Model<OutboxEventDocument>
    | undefined) ??
  mongoose.model<OutboxEventDocument>("OutboxEvent", outboxEventSchema);
