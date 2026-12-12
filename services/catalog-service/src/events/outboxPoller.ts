import { OutboxPoller, resolveTopic } from "@nexus/kafka";
import config from "../config/index.js";
import logger from "../utils/logger.js";
import { publishOutboxEvent } from "./eventBus.js";
import { mongoOutboxDb } from "./mongoOutboxAdapter.js";

/** Thin per-service wiring of the shared engine (ADR 0009/0010): the Mongo
 * adapter stands in for Prisma, everything else is the shared poller. */
const outbox = new OutboxPoller({
  prisma: mongoOutboxDb,
  serviceName: config.serviceName,
  resolveTopic,
  publish: publishOutboxEvent,
  logger,
  options: {
    sweepIntervalMs: config.outbox.sweep_interval_ms,
    maxBackoffMs: config.outbox.sweep_interval_ms,
  },
});

let started = false;

export async function startOutboxPoller(): Promise<void> {
  if (started) return;
  started = true;
  await outbox.start();
}

export async function stopOutboxPoller(): Promise<void> {
  started = false;
  await outbox.stop();
}

/**
 * Wake the drain after a transaction that wrote an outbox row COMMITTED.
 * Never call inside the transaction. Fire-and-forget on purpose.
 */
export function triggerOutbox(): void {
  if (!started) return;

  void outbox.trigger().catch((error: unknown) => {
    logger.error("[OutboxPoller] Triggered drain failed", error);
  });
}
