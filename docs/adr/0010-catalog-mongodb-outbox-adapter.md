# 0010 — catalog-service on MongoDB; Mongoose adapter for the shared outbox engine

- Status: Accepted
- Date: 2026-12-12
- Deciders: Nexus engineering

## Context

`catalog-service` stores shops, categories, products (with free-form
attributes) and reviews on MongoDB Atlas via Mongoose (`TODO.md`). Every
other service is Postgres/Prisma. The shared outbox engine in
`packages/kafka` (ADR 0009) is typed against a Prisma `outboxEvent`
delegate, and its `writeOutboxEvent` requires a Prisma transaction client.

## Decision

- **Reuse the shared engine via an adapter.** catalog-service implements the
  poller's narrow `OutboxEventDb` delegate over its Mongoose `OutboxEvent`
  model (`src/events/mongoOutboxAdapter.ts`) and writes outbox rows through
  the same adapter inside Mongo sessions (`withTransaction`). The poller's
  claim/lock/backoff/DLQ logic, event-triggered drain, and 20-minute fallback
  sweep (ADR 0009) are reused verbatim — no per-service engine copy.
- **Mongo transactions are the atomicity unit**, matching the Postgres
  services' `$transaction` semantics: entity write + aggregate updates +
  outbox insert commit or roll back together; `triggerOutbox()` fires only
  after commit. Atlas (replica set) and the single-node replSet used in
  tests both support this.
- **Publish the canonical envelope from row columns.** The poller constructs
  `{eventType, aggregateId, payload}` from the outbox row when publishing
  (fixing a drift where only the inner payload reached Kafka). The envelope
  `aggregateId` is `z.string().min(1)` because Mongo ids are ObjectId hex,
  not UUIDs. Kafka message key remains the outbox row id and is the consumer
  dedup key.

## Consequences

- One translation point absorbs Prisma-isms (where/orderBy/take shapes);
  changing the shared engine's delegate later means updating one adapter.
- catalog-service gains transaction-retry handling (`TransientTransaction-
  Error`) that Prisma services get from their client.
- If a second Mongo service appears, the adapter graduates into
  `packages/kafka` as a Mongo delegate implementation (2+ consumer rule).
