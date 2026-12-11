import { createEventBus, type EventBus } from "@nexus/kafka";
import logger from "../utils/logger.js";
import { kafka, producer } from "../lib/kafka.js";

/**
 * identity-service's single {@link EventBus} instance.
 *
 * WHY `createEventBus()` is called EXACTLY ONCE here (and nowhere else in this
 * service): the factory is not a singleton — every call builds a fresh closure
 * with its own `isProducerConnected` flag and its own `consumers` set. A second
 * call would therefore create a parallel EventBus that:
 *   - re-`connect()`s the shared producer because its flag starts `false`, and
 *   - is invisible to `disconnect()`, leaking consumer group members and
 *     producer sockets on shutdown (the graceful-shutdown path only knows
 *     about the instance it holds).
 *
 * So every other file MUST import this exported instance rather than calling
 * the factory itself. That keeps producer connection state and the consumer
 * registry authoritative in one place, which is what makes
 * `eventBus.disconnect()` a complete shutdown.
 *
 * `null` when Kafka credentials are unconfigured (see `config/kafka.ts`):
 * publishing is disabled rather than crashing local/dev runs without a broker.
 */
export const eventBus: EventBus | null =
  kafka && producer ? createEventBus(kafka, producer, logger) : null;

/**
 * Outbox `publish` adapter. Wraps this service's single EventBus so the shared
 * `OutboxPoller` has a ready-to-call publisher. `EventBus.publish` rethrows on
 * failure (so the poller's retry/DLQ path triggers); when Kafka is unconfigured
 * the poller gets a logged no-op instead of crashing local/dev runs.
 *
 * Signature matches `@nexus/kafka`'s `OutboxPublishFn` ({ topic, key, value,
 * traceparent? }).
 */
export const publishOutboxEvent = eventBus
  ? (params: {
      topic: string;
      key: string;
      value: unknown;
      traceparent?: string;
    }) => eventBus.publish(params)
  : async () => {
      logger.warn("[OutboxPoller] EventBus not available — cannot publish");
    };
