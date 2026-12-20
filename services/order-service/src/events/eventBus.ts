import { createEventBus, type EventBus } from "@nexus/kafka";
import logger from "../utils/logger.js";
import { kafka, producer } from "../lib/kafka.js";

/**
 * order-service's single EventBus instance. `createEventBus()` is not a
 * singleton factory, so it is called exactly once here; every producer/outbox
 * path imports this module.
 */
export const eventBus: EventBus | null =
  kafka && producer ? createEventBus(kafka, producer, logger) : null;

export const publishOutboxEvent = eventBus
  ? (params: {
      topic: string;
      key: string;
      value: unknown;
      traceparent?: string;
    }) => eventBus.publish(params)
  : async (params: {
      topic: string;
      key: string;
      value: unknown;
      traceparent?: string;
    }) => {
      logger.warn("[OutboxPoller] EventBus not available — cannot publish", {
        topic: params.topic,
        key: params.key,
      });
    };
