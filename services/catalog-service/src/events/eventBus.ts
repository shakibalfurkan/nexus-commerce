import { createEventBus, type EventBus } from "@nexus/kafka";
import logger from "../utils/logger.js";
import { kafka, producer } from "../lib/kafka.js";

/**
 * catalog-service's single EventBus instance — same contract as
 * identity-service: the factory is NOT a singleton, so this module is the
 * only place it may be called. Null when Kafka is unconfigured.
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
  : async () => {
      logger.warn("[OutboxPoller] EventBus not available — cannot publish");
    };
