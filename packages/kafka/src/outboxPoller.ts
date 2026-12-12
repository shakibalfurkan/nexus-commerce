import type { Logger } from "@nexus/logger";
import {
  DEFAULT_OUTBOX_POLLER_OPTIONS,
  OutboxConnectionError,
  OutboxPublishError,
  type OutboxEventRow,
  type OutboxPollerDeps,
  type OutboxPollerOptions,
} from "./types.js";
import { calculateBackoff } from "./backoff.js";
import { publishDeadLetterEvent } from "./deadLetter.js";

interface BatchResult {
  claimed: number;
  completed: number;
  failed: number;
}

/**
 * Generic outbox poller — one implementation for every service.
 *
 * The poller accepts the service's Prisma client, its canonical service name,
 * its event→topic mapping, and its Kafka publisher via {@link OutboxPollerDeps}.
 * No service name, table name, or topic is hardcoded, so it runs identically
 * for any service whose OutboxEvent table matches the shared shape.
 *
 * Delivery pipeline:
 *   1. Claim up to `batchSize` PENDING rows (respecting a lock timeout so rows
 *      orphaned by a crash are reaped, not stuck forever).
 *   2. Mark them PROCESSING with a locking identity so a concurrent poller
 *      instance never double-delivers the same batch.
 *   3. Publish each to its topic via the injected `publish` (which MUST throw on
 *      failure so we never mark a row COMPLETED that was not delivered).
 *   4. Success → COMPLETED. Failure → retry with backoff, or DEAD + DLQ once
 *      `maxRetries` is exhausted.
 *
 * Delivery is EVENT-TRIGGERED (ADR 0009): services call `trigger()` after the
 * transaction that wrote an outbox row commits, plus once at startup. There is
 * no constant poll loop. A fallback sweep runs every `sweepIntervalMs`
 * (default 20 minutes) to catch a missed trigger, a crash, or rows left by a
 * previous process. This preserves Neon's scale-to-zero: the compute is woken
 * by real work, not by a 5-second timer.
 *
 * Failure handling uses drain-level exponential backoff capped at the sweep
 * interval. A failed publish leaves the row PENDING and stops the current
 * drain, so the same unhealthy row is not retried in a tight loop. The next
 * attempt is scheduled with a one-shot timer; the retry count persisted on the
 * row still drives the DEAD/DLQ threshold.
 *
 * WHY the `isDraining` guard exists: `trigger()` can be called by an HTTP
 * request while a drain is already running. Rather than start a concurrent
 * claim (double delivery + lost updates), it sets `rerunRequested` so the
 * active drain runs exactly once more after the current pass finishes.
 */
export class OutboxPoller {
  private readonly deps: OutboxPollerDeps;
  private readonly options: OutboxPollerOptions;
  private readonly logger: Logger;

  private isStarted = false;
  private isDraining = false;
  private rerunRequested = false;
  private activeDrain: Promise<void> | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private nextRetryAt = 0;
  private consecutiveFailures = 0;
  private lastCleanupAt = 0;

  constructor(deps: OutboxPollerDeps) {
    this.deps = deps;
    this.options = { ...DEFAULT_OUTBOX_POLLER_OPTIONS, ...deps.options };
    this.logger = deps.logger;
  }

  /**
   * Start the poller: drain rows written before startup, then arm the fallback
   * sweep. No constant polling loop is created.
   */
  async start(): Promise<void> {
    if (this.isStarted) {
      this.logger.warn("[OutboxPoller] Already running");
      return;
    }
    this.isStarted = true;
    this.nextRetryAt = 0;
    this.consecutiveFailures = 0;
    this.logger.info(
      `[OutboxPoller] Started. Event-triggered drain, fallback sweep ${this.options.sweepIntervalMs}ms, batch ${this.options.batchSize}`,
    );

    this.sweepTimer = setInterval(() => {
      this.trigger().catch((error: unknown) => {
        this.logger.error("[OutboxPoller] Sweep drain failed", error);
      });
    }, this.options.sweepIntervalMs);
    this.sweepTimer.unref();

    // Drain rows written before startup so they are not delayed to the sweep.
    await this.trigger();
  }

  /**
   * Stop the sweep/retry timers and await any in-flight drain (graceful
   * shutdown). Without awaiting, SIGTERM could kill a mid-publish run and leave
   * a row PROCESSING until `lockTimeoutMs` reaps it.
   */
  async stop(): Promise<void> {
    this.isStarted = false;

    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    if (this.activeDrain) {
      try {
        await this.activeDrain;
      } catch (error) {
        this.logger.warn(
          "[OutboxPoller] In-flight drain failed during stop",
          error,
        );
      }
    }
    this.logger.info("[OutboxPoller] Stopped");
  }

  /**
   * Request a drain. Called by services after a successful commit that wrote
   * an outbox row, and by the fallback sweep.
   *
   * If a drain is already running, this marks one extra pass instead of
   * starting a second concurrent drain.
   */
  trigger(): Promise<void> {
    if (!this.isStarted) return Promise.resolve();
    if (Date.now() < this.nextRetryAt) return Promise.resolve();

    if (this.isDraining) {
      this.rerunRequested = true;
      return this.activeDrain ?? Promise.resolve();
    }

    return this.startDrain();
  }

  private startDrain(): Promise<void> {
    this.isDraining = true;

    const run = (async () => {
      try {
        do {
          this.rerunRequested = false;
          await this.drain();
        } while (this.rerunRequested && this.isStarted);
      } catch (error) {
        this.logger.error("[OutboxPoller] Unhandled drain error", error);
        this.registerFailure();
      } finally {
        this.isDraining = false;
        this.activeDrain = null;
      }
    })();

    this.activeDrain = run;
    return run;
  }

  /**
   * Drain every currently-available batch. A batch that fails stops the drain
   * so retries are governed by backoff, not by an immediate re-claim.
   */
  private async drain(): Promise<void> {
    let hadFailure = false;
    let publishedAny = false;

    while (this.isStarted && Date.now() >= this.nextRetryAt) {
      const result = await this.processNextBatch();

      if (result.claimed === 0) break;
      if (result.completed > 0) publishedAny = true;
      if (result.failed > 0) {
        hadFailure = true;
        break;
      }
    }

    if (hadFailure) {
      this.registerFailure();
    } else if (publishedAny) {
      this.registerSuccess();
    }
  }

  private registerSuccess(): void {
    this.consecutiveFailures = 0;
    this.nextRetryAt = 0;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private registerFailure(): void {
    this.consecutiveFailures += 1;

    const cap = Math.min(
      this.options.maxBackoffMs,
      this.options.sweepIntervalMs,
    );
    const delay = calculateBackoff(
      this.consecutiveFailures - 1,
      this.options.baseBackoffMs,
      cap,
    );

    this.nextRetryAt = Date.now() + delay;

    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      // The timer firing means the backoff window is over; clear the gate
      // explicitly so an early timer tick cannot silently skip the retry.
      this.nextRetryAt = 0;
      this.trigger().catch((error: unknown) => {
        this.logger.error("[OutboxPoller] Backoff retry failed", error);
      });
    }, delay);
    this.retryTimer.unref();

    this.logger.warn(
      `[OutboxPoller] Drain failed (streak ${this.consecutiveFailures}). Retrying in ${delay}ms (cap ${cap}ms)`,
    );
  }

  private async processNextBatch(): Promise<BatchResult> {
    const empty: BatchResult = { claimed: 0, completed: 0, failed: 0 };

    // Hourly retention cleanup: drop COMPLETED outbox rows older than 7 days.
    const nowMs = Date.now();
    if (nowMs - this.lastCleanupAt >= 60 * 60 * 1000) {
      this.lastCleanupAt = nowMs;
      try {
        await this.deps.prisma.outboxEvent.deleteMany({
          where: {
            status: "COMPLETED",
            processedAt: { lt: new Date(nowMs - 7 * 24 * 60 * 60 * 1000) },
          },
        });
      } catch (error) {
        this.logger.warn("[OutboxPoller] Retention cleanup failed", error);
      }
    }

    const now = new Date();
    const lockTimeout = new Date(now.getTime() - this.options.lockTimeoutMs);

    try {
      const events = await this.deps.prisma.outboxEvent.findMany({
        where: {
          status: "PENDING",
          AND: [
            {
              OR: [{ lockedAt: null }, { lockedAt: { lt: lockTimeout } }],
            },
          ],
        },
        orderBy: { createdAt: "asc" },
        take: this.options.batchSize,
      });

      if (events.length === 0) return empty;

      // Claim the batch as PROCESSING so a concurrent poller never re-picks it.
      const eventIds = events.map((event) => event.id);
      await this.deps.prisma.outboxEvent.updateMany({
        where: { id: { in: eventIds } },
        data: {
          status: "PROCESSING",
          lockedAt: now,
          lockedBy: `outbox-poller-${this.deps.serviceName}-${process.pid}`,
        },
      });

      let completed = 0;
      let failed = 0;

      for (const event of events) {
        if (!this.isStarted) break;
        if (await this.processEvent(event)) {
          completed += 1;
        } else {
          failed += 1;
        }
      }

      return { claimed: events.length, completed, failed };
    } catch (error) {
      // Distinguishable DB/connection failure path (typed, not swallowed).
      const err =
        error instanceof OutboxConnectionError
          ? error
          : new OutboxConnectionError(
              `Outbox batch query/claim failed: ${
                error instanceof Error ? error.message : String(error)
              }`,
              { cause: error },
            );
      this.logger.error(err.message, error);
      return { claimed: 0, completed: 0, failed: 1 };
    }
  }

  /** Publish one event. Returns true only after Kafka acknowledged it. */
  private async processEvent(event: OutboxEventRow): Promise<boolean> {
    try {
      const topic = this.deps.resolveTopic(event.eventType);
      try {
        await this.deps.publish({
          topic,
          key: event.id,
          // Canonical wire envelope (packages/event-contracts): the row's
          // payload column holds only the inner payload, so the full
          // envelope is reconstructed here from the row columns.
          value: {
            eventType: event.eventType,
            aggregateId: event.aggregateId,
            payload: event.payload,
          },
          ...(event.traceparent !== null && event.traceparent !== undefined
            ? { traceparent: event.traceparent }
            : {}),
        });
      } catch (error) {
        // Normalize any publisher failure into the typed error path so retry /
        // DLQ decisions branch on an explicit OutboxPublishError.
        throw new OutboxPublishError(event.id, event.eventType, error);
      }

      await this.deps.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: "COMPLETED",
          processedAt: new Date(),
          lockedAt: null,
          lockedBy: null,
        },
      });

      this.logger.debug(
        `[OutboxPoller] Event ${event.id} (${event.eventType}) published to ${topic}`,
      );
      return true;
    } catch (error) {
      try {
        await this.handleFailure(event, error);
      } catch (failureError) {
        // Never let a failed retry write abort the batch loop silently.
        this.logger.error(
          `[OutboxPoller] Could not record failure for event ${event.id}`,
          failureError,
        );
      }
      return false;
    }
  }

  private async handleFailure(
    event: OutboxEventRow,
    error: unknown,
  ): Promise<void> {
    const newRetryCount = event.retryCount + 1;
    const errorMessage = error instanceof Error ? error.message : String(error);

    if (newRetryCount >= this.options.maxRetries) {
      // Exhausted — park as DEAD and route to DLQ (DB DEAD row is truth).
      await this.deps.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: "DEAD",
          retryCount: newRetryCount,
          lastError: errorMessage,
          lockedAt: null,
          lockedBy: null,
        },
      });
      this.logger.error(
        `[OutboxPoller] Event ${event.id} (${event.eventType}) moved to DEAD after ${newRetryCount} retries`,
        error,
      );
      await publishDeadLetterEvent({
        serviceName: this.deps.serviceName,
        eventId: event.id,
        eventType: event.eventType,
        errorMessage,
        publish: this.deps.publish,
        logger: this.logger,
      });
      return;
    }

    // Retry: restore to PENDING and release the lock. The drain-level backoff
    // (see registerFailure) decides when the next attempt runs.
    const backoffMs = calculateBackoff(
      newRetryCount,
      this.options.baseBackoffMs,
      this.options.maxBackoffMs,
    );
    await this.deps.prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: "PENDING",
        retryCount: newRetryCount,
        lastError: errorMessage,
        lockedAt: null,
        lockedBy: null,
      },
    });
    this.logger.warn(
      `[OutboxPoller] Event ${event.id} (${event.eventType}) failed (retry ${newRetryCount}/${this.options.maxRetries}). Next attempt after drain backoff (~${backoffMs}ms)`,
      error,
    );
  }
}
