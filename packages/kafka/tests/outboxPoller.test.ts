import { afterEach, describe, expect, it, vi } from "vitest";
import { OutboxPoller } from "../src/outboxPoller.js";
import { KafkaTopics, DLQEventTypes } from "@nexus/event-contracts";
import type { Logger } from "@nexus/logger";
import type {
  OutboxEventDb,
  OutboxEventRow,
  OutboxUpdateArgs,
  OutboxUpdateManyArgs,
} from "../src/types.js";

const noopLog: Logger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  http: vi.fn(),
};

type PublishCall = { topic: string; key: string; value: unknown };

function makeRow(overrides: Partial<OutboxEventRow> = {}): OutboxEventRow {
  return {
    id: "e-1",
    aggregateId: "agg-1",
    eventType: "user.registered",
    payload: { eventType: "user.registered", aggregateId: "agg-1" },
    traceparent: null,
    status: "PENDING",
    retryCount: 0,
    maxRetries: 5,
    lastError: null,
    lockedAt: null,
    lockedBy: null,
    processedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

/** Minimal in-memory stand-in for the Prisma `outboxEvent` delegate. */
function createFakeDb(rows: OutboxEventRow[]): OutboxEventDb {
  return {
    outboxEvent: {
      findMany: async (args) => {
        const cutoff = new Date(Date.now() - 1_000);
        return rows
          .filter(
            (row) =>
              row.status === "PENDING" &&
              (row.lockedAt === null || row.lockedAt < cutoff),
          )
          .slice(0, args.take)
          .map((row) => ({ ...row }));
      },
      updateMany: async (args: OutboxUpdateManyArgs) => {
        for (const id of args.where.id.in) {
          const row = rows.find((candidate) => candidate.id === id);
          if (row) Object.assign(row, args.data);
        }
        return { count: args.where.id.in.length };
      },
      update: async (args: OutboxUpdateArgs) => {
        const row = rows.find((candidate) => candidate.id === args.where.id)!;
        Object.assign(row, args.data);
        return { ...row };
      },
      deleteMany: async () => ({ count: 0 }),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("OutboxPoller", () => {
  it("drains a pending event on startup and marks it COMPLETED", async () => {
    const rows: OutboxEventRow[] = [makeRow()];
    const published: PublishCall[] = [];
    const db = createFakeDb(rows);

    const poller = new OutboxPoller({
      prisma: db,
      serviceName: "identity-service",
      resolveTopic: () => KafkaTopics.DOMAIN_EVENTS,
      publish: async (p) => {
        published.push(p);
      },
      logger: noopLog,
      options: { maxRetries: 1, sweepIntervalMs: 60_000 },
    });

    await poller.start();

    expect(published).toHaveLength(1);
    expect(published[0]!.topic).toBe(KafkaTopics.DOMAIN_EVENTS);
    // Wire value is the canonical envelope reconstructed from row columns,
    // with the inner payload nested under `payload`.
    expect(published[0]!.value).toEqual({
      eventType: "user.registered",
      aggregateId: "agg-1",
      payload: { eventType: "user.registered", aggregateId: "agg-1" },
    });
    expect(rows[0]!.status).toBe("COMPLETED");
    expect(rows[0]!.lockedBy).toBeNull();
    await poller.stop();
  });

  it("drains pending rows left behind by a previous process (restart)", async () => {
    const rows: OutboxEventRow[] = [
      makeRow({ id: "e-old-1" }),
      makeRow({ id: "e-old-2" }),
    ];
    const published: PublishCall[] = [];
    const db = createFakeDb(rows);

    const poller = new OutboxPoller({
      prisma: db,
      serviceName: "identity-service",
      resolveTopic: () => KafkaTopics.DOMAIN_EVENTS,
      publish: async (p) => {
        published.push(p);
      },
      logger: noopLog,
      options: { sweepIntervalMs: 60_000 },
    });

    await poller.start();

    expect(published.map((call) => call.key).sort()).toEqual([
      "e-old-1",
      "e-old-2",
    ]);
    expect(rows.every((row) => row.status === "COMPLETED")).toBe(true);
    await poller.stop();
  });

  it("marks an event DEAD and routes it to the DLQ once publish fails past maxRetries", async () => {
    const rows: OutboxEventRow[] = [makeRow()];
    const published: PublishCall[] = [];
    const db = createFakeDb(rows);

    const poller = new OutboxPoller({
      prisma: db,
      serviceName: "identity-service",
      resolveTopic: () => KafkaTopics.DOMAIN_EVENTS,
      publish: async (p) => {
        published.push(p);
        if (p.topic !== KafkaTopics.DLQ) {
          throw new Error("kafka down");
        }
      },
      logger: noopLog,
      options: { maxRetries: 1, sweepIntervalMs: 60_000 },
    });

    await poller.start();

    expect(rows[0]!.status).toBe("DEAD");
    expect(rows[0]!.retryCount).toBe(1);
    // The publish error is wrapped into the typed OutboxPublishError path.
    expect(rows[0]!.lastError).toContain("kafka down");

    const dlqCall = published[1];
    expect(dlqCall).toBeDefined();
    expect(dlqCall!.topic).toBe(KafkaTopics.DLQ);
    const dlqValue = dlqCall!.value as Record<string, unknown>;
    expect(dlqValue.eventType).toBe(DLQEventTypes.DEAD_LETTER_EVENT);
    expect(dlqValue.payload).toHaveProperty("failedAt");
    await poller.stop();
  });

  it("retries (back to PENDING) before exhausting and only then goes DEAD", async () => {
    const rows: OutboxEventRow[] = [makeRow()];
    const published: PublishCall[] = [];
    const db = createFakeDb(rows);

    const poller = new OutboxPoller({
      prisma: db,
      serviceName: "identity-service",
      resolveTopic: () => KafkaTopics.DOMAIN_EVENTS,
      publish: async (p) => {
        published.push(p);
        if (p.topic !== KafkaTopics.DLQ) {
          throw new Error("kafka down");
        }
      },
      logger: noopLog,
      options: { maxRetries: 2, baseBackoffMs: 0, sweepIntervalMs: 60_000 },
    });

    await poller.start();

    // First drain: publish throws → row goes back to PENDING with retryCount 1.
    expect(rows[0]!.status).toBe("PENDING");
    expect(rows[0]!.retryCount).toBe(1);

    // A zero base backoff makes the next trigger immediately eligible.
    await poller.trigger();

    expect(rows[0]!.status).toBe("DEAD");
    expect(rows[0]!.retryCount).toBe(2);
    await poller.stop();
  });

  it("recovers after Kafka comes back (down then up)", async () => {
    const rows: OutboxEventRow[] = [makeRow()];
    const published: PublishCall[] = [];
    let kafkaDown = true;
    const db = createFakeDb(rows);

    const poller = new OutboxPoller({
      prisma: db,
      serviceName: "identity-service",
      resolveTopic: () => KafkaTopics.DOMAIN_EVENTS,
      publish: async (p) => {
        if (kafkaDown) throw new Error("kafka down");
        published.push(p);
      },
      logger: noopLog,
      options: { baseBackoffMs: 0, sweepIntervalMs: 60_000 },
    });

    await poller.start();

    expect(rows[0]!.status).toBe("PENDING");
    expect(rows[0]!.retryCount).toBe(1);
    expect(published).toHaveLength(0);

    kafkaDown = false;
    await poller.trigger();

    expect(rows[0]!.status).toBe("COMPLETED");
    expect(published).toHaveLength(1);
    await poller.stop();
  });

  it("runs exactly one extra drain when triggered during a running drain", async () => {
    const rows: OutboxEventRow[] = [makeRow({ id: "e-1" })];
    const published: PublishCall[] = [];
    const base = createFakeDb(rows);

    let findCalls = 0;
    let releaseSecondFind!: () => void;
    const secondFindGate = new Promise<void>((resolve) => {
      releaseSecondFind = resolve;
    });
    let signalSecondFindStarted!: () => void;
    const secondFindStarted = new Promise<void>((resolve) => {
      signalSecondFindStarted = resolve;
    });

    const db: OutboxEventDb = {
      outboxEvent: {
        ...base.outboxEvent,
        findMany: async (args) => {
          findCalls += 1;
          if (findCalls === 2) {
            // Snapshot BEFORE the gate: this drain sees no more rows and is
            // about to finish when the concurrent trigger arrives.
            const snapshot: OutboxEventRow[] = [];
            signalSecondFindStarted();
            await secondFindGate;
            return snapshot;
          }
          return base.outboxEvent.findMany(args);
        },
      },
    };

    const poller = new OutboxPoller({
      prisma: db,
      serviceName: "identity-service",
      resolveTopic: () => KafkaTopics.DOMAIN_EVENTS,
      publish: async (p) => {
        published.push(p);
      },
      logger: noopLog,
      options: { sweepIntervalMs: 60_000 },
    });

    const startPromise = poller.start();
    await secondFindStarted;

    // A business commit lands while the first drain is finishing its last scan.
    rows.push(makeRow({ id: "e-2" }));
    const triggerPromise = poller.trigger();

    releaseSecondFind();
    await Promise.all([startPromise, triggerPromise]);

    expect(published.map((call) => call.key).sort()).toEqual(["e-1", "e-2"]);
    expect(rows.every((row) => row.status === "COMPLETED")).toBe(true);
    await poller.stop();
  });

  it("sweeps a missed trigger after the fallback interval", async () => {
    vi.useFakeTimers();
    const rows: OutboxEventRow[] = [];
    const published: PublishCall[] = [];
    const db = createFakeDb(rows);

    const poller = new OutboxPoller({
      prisma: db,
      serviceName: "identity-service",
      resolveTopic: () => KafkaTopics.DOMAIN_EVENTS,
      publish: async (p) => {
        published.push(p);
      },
      logger: noopLog,
      options: { sweepIntervalMs: 1_000 },
    });

    await poller.start();
    expect(published).toHaveLength(0);

    // Simulate a commit whose trigger was lost, then let the safety sweep run.
    rows.push(makeRow({ id: "e-missed" }));
    await vi.advanceTimersByTimeAsync(1_000);

    expect(published.map((call) => call.key)).toEqual(["e-missed"]);
    expect(rows[0]!.status).toBe("COMPLETED");
    await poller.stop();
  });
});
