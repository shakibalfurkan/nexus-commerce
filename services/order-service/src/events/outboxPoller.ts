import { OutboxPoller, resolveTopic } from "@nexus/kafka";
import config from "../config/index.js";
import { prisma } from "../lib/prisma.js";
import logger from "../utils/logger.js";
import { publishOutboxEvent } from "./eventBus.js";

/** Thin per-service wiring of the shared @nexus/kafka outbox engine (ADR 0009). */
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
 * Wake the outbox drain after the transaction that wrote an outbox row has
 * COMMITTED. Never call inside `prisma.$transaction`; fire-and-forget on
 * purpose so HTTP responses do not wait for Kafka.
 */
export function triggerOutbox(): void {
  if (!started) return;

  void outbox.trigger().catch((error: unknown) => {
    logger.error("[OutboxPoller] Triggered drain failed", error);
  });
}
