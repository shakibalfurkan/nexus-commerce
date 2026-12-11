# 0009 — Event-Triggered Outbox Delivery on Neon

- Status: Accepted
- Date: 2026-12-08
- Deciders: Nexus engineering
- Supersedes: [0001](0001-outbox-delivery-strategy.md)

## Context

ADR 0001 standardised on a single shared `OutboxPoller` that re-scanned the
`outbox_events` table every 5 seconds. That was correct for the original
always-on Aiven compute: the database stayed awake anyway, and a short interval
kept domain-event latency low.

The platform now runs PostgreSQL on **Neon Free**. Neon scales compute to zero
after a few idle minutes and bills compute by CU-hour (100 CU-hours per project
per month). A 5-second poller prevents scale-to-zero: at the always-on 0.25 CU
minimum it consumes roughly 182.5 CU-hours per month, exhausting the budget in
about 16–17 days even with no traffic. The poller also issues a query every
5 seconds forever, so the database is never idle.

The outbox still needs a durability guarantee: an event written in a committed
transaction must eventually reach Kafka, even if the process crashes before it
publishes or a wake-up is lost.

## Decision

Replace the constant interval poller with an **event-triggered drain plus a
slow fallback sweep**.

- **No constant delivery timer.** There is no 5-second loop and no "poll while
  active" mode.
- **Trigger after commit.** Each service calls `triggerOutbox()` (which calls
  `OutboxPoller.trigger()`) after the transaction that wrote the outbox row has
  committed. It is never called inside the transaction — a rolled-back row must
  not be published.
- **Startup drain.** `start()` drains any rows left by a previous process
  before serving traffic.
- **Fallback sweep.** A single timer runs every `OUTBOX_SWEEP_INTERVAL_MS`
  (default **20 minutes**, configurable per service). It catches a lost
  trigger, a crash, or rows written while the process was down. Twenty minutes
  is short enough for a safety net and sparse enough to preserve scale-to-zero.
- **Single-run guard.** If `trigger()` arrives while a drain is running, it sets
  a rerun flag instead of starting a concurrent drain. The active drain runs
  exactly once more after it finishes. No overlapping claim/publish passes.
- **Batched publish with acknowledgement.** Each pass claims up to `batchSize`
  rows as `PROCESSING`, publishes them, and marks a row `COMPLETED` only after
  Kafka acknowledges the publish. A failed publish never marks the row
  published.
- **Exponential backoff, capped at the sweep interval.** A drain that hits a
  publish failure stops immediately (so it cannot hot-loop the same row) and
  schedules a one-shot retry with exponential backoff, capped at
  `OUTBOX_SWEEP_INTERVAL_MS`. The persisted `retryCount` still drives the
  existing DEAD + DLQ threshold after 5 attempts.
- **Shared implementation.** The engine lives in `packages/kafka`; services
  supply Prisma, topic routing, and the publisher. No per-service copy.

## Consequences

- **Neon budget preserved.** The compute is woken by real writes, the startup
  drain, or at most one sweep every 20 minutes — not every 5 seconds.
  Scale-to-zero remains effective.
- **Latency.** Events are normally published immediately after commit (fire-
  and-forget drain). The worst case is bounded by the sweep interval only when
  the trigger is lost; it is not the steady-state path.
- **Durability.** Unchanged. Rows stay in the database until Kafka acknowledges
  them, the startup/sweep paths recover missed work, and the claim/lock plus
  `lockTimeoutMs` still prevent double delivery.
- **Operational surface.** One timer per service instead of a tight loop; one
  extra env var (`OUTBOX_SWEEP_INTERVAL_MS`).
- **Trade-off.** A crash between commit and trigger is repaired only at the
  next startup or sweep, so a rare event can be delayed up to 20 minutes. That
  is acceptable for this system's event semantics; a lower sweep interval is a
  configuration change, not a code change.

## Notes

- `notification-service` is a Kafka **consumer** only. It has no `OutboxEvent`
  table and therefore does not instantiate the poller; its DLQ publishing is
  direct. The shared engine is ready for any future service that gains an
  outbox.
- Health endpoints remain database-free. They must not query Neon, or every
  health probe would defeat scale-to-zero and add connection pressure.
