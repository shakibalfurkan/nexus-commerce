import { OutboxPoller, resolveTopic } from "@nexus/kafka";
import { prisma } from "../lib/prisma.js";
import { publishOutboxEvent } from "./eventBus.js";
import logger from "../utils/logger.js";
import config from "../config/index.js";

// Thin per-service adapter: supplies the Prisma client, its canonical service
// name, the EventBus-backed publisher, the event-type → topic resolver, and the
// fallback sweep interval to the shared OutboxPoller.
const outbox = new OutboxPoller({
  prisma,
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
 * Wake the outbox drain after a transaction that wrote an outbox row has
 * COMMITTED. Never call this inside `prisma.$transaction` — a row that later
 * rolls back must not be published.
 *
 * Fire-and-forget on purpose: the HTTP response should not wait for Kafka.
 * Failures are handled by the poller (backoff + DLQ) and logged here.
 */
export function triggerOutbox(): void {
  if (!started) return;

  void outbox.trigger().catch((error: unknown) => {
    logger.error("[OutboxPoller] Triggered drain failed", error);
  });
}
