import type { ClientSession } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import type {
  OutboxEventDb,
  OutboxEventRow,
  OutboxFindManyArgs,
} from "@nexus/kafka";
import { OutboxEventModel, type OutboxEventDocument } from "./outboxEvent.model.js";

/**
 * The single Prisma→Mongoose translation point (ADR 0010, decision D1).
 * The shared OutboxPoller speaks Prisma delegate calls; this adapter
 * executes that exact contract against the Mongo `outbox_events`
 * collection. It is deliberately narrow: it implements only the four
 * delegate methods the poller calls, with this service's fixed query
 * shapes, instead of a generic Prisma-arg interpreter.
 */

function toRow(doc: OutboxEventDocument): OutboxEventRow {
  return {
    id: String(doc._id),
    aggregateId: doc.aggregateId,
    eventType: doc.eventType,
    payload: doc.payload,
    traceparent: doc.traceparent ?? null,
    status: doc.status,
    retryCount: doc.retryCount,
    maxRetries: doc.maxRetries,
    lastError: doc.lastError ?? null,
    lockedAt: doc.lockedAt ?? null,
    lockedBy: doc.lockedBy ?? null,
    processedAt: doc.processedAt ?? null,
    createdAt: doc.createdAt,
  };
}

function lockCutoff(args: OutboxFindManyArgs): Date {
  const orClause = args.where.AND?.[0]?.OR ?? [];
  for (const clause of orClause) {
    const locked = (clause as { lockedAt?: { lt?: Date } }).lockedAt;
    if (locked?.lt instanceof Date) return locked.lt;
  }
  return new Date();
}

export const mongoOutboxDb: OutboxEventDb = {
  outboxEvent: {
    async findMany(args) {
      const docs = await OutboxEventModel.find({
        status: "PENDING",
        $or: [{ lockedAt: null }, { lockedAt: { $lt: lockCutoff(args) } }],
      })
        .sort({ createdAt: 1 })
        .limit(args.take)
        .lean()
        .exec();
      return docs.map((d) => toRow(d as unknown as OutboxEventDocument));
    },
    async updateMany(args) {
      const result = await OutboxEventModel.updateMany(
        { _id: { $in: args.where.id.in } },
        { $set: { ...args.data } },
      ).exec();
      return { count: result.modifiedCount };
    },
    async update(args) {
      const doc = await OutboxEventModel.findByIdAndUpdate(
        args.where.id,
        { $set: { ...args.data } },
        { new: true },
      ).exec();
      if (!doc) {
        throw new Error(`OutboxEvent ${args.where.id} not found`);
      }
      return toRow(doc);
    },
    async deleteMany(args) {
      const result = await OutboxEventModel.deleteMany({
        status: "COMPLETED",
        processedAt: { $lt: args.where.processedAt.lt },
      }).exec();
      return { count: result.deletedCount ?? 0 };
    },
  },
};

export interface CatalogOutboxEventInput {
  eventType: string;
  aggregateId: string;
  /** Inner payload only; the poller wraps it in the canonical envelope. */
  payload: unknown;
}

/**
 * Writes an outbox row inside the caller's Mongo transaction (session is
 * REQUIRED — no fallback to a global client, mirroring writeOutboxEvent's
 * contract in @nexus/kafka). Trigger the drain only after commit.
 */
export async function writeCatalogOutboxEvent(
  session: ClientSession,
  event: CatalogOutboxEventInput,
  traceparent?: string,
): Promise<string> {
  const id = uuidv4();
  await OutboxEventModel.create(
    [
      {
        _id: id,
        aggregateId: event.aggregateId,
        eventType: event.eventType,
        payload: event.payload,
        traceparent: traceparent ?? null,
        status: "PENDING",
        retryCount: 0,
        maxRetries: 5,
      },
    ],
    { session },
  );
  return id;
}
