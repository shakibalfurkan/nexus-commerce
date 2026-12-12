import {
  KafkaTopics,
  SellerDomainEventSchema,
  UserDomainEventTypes,
  UserDeletedEventSchema,
  UserRestoredEventSchema,
  type TSellerDomainEvent,
} from "@nexus/event-contracts";
import { publishDeadLetterEvent, type SubscribeMessageContext } from "@nexus/kafka";
import { withMongoTransaction } from "../lib/mongoose.js";
import * as ProcessedEventRepository from "../repositories/processedEvent.js";
import logger from "../utils/logger.js";
import { eventBus } from "./eventBus.js";
import { applySellerLifecycleEvent } from "./handlers/sellerLifecycle.js";
import { applyUserDeleted, applyUserRestored } from "./handlers/userLifecycle.js";
import { triggerOutbox } from "./outboxPoller.js";

const CONSUMER_GROUP_ID = "catalog-service-domain-event";

const SELLER_EVENT_TYPES = new Set<string>([
  "seller.approved",
  "seller.suspended",
  "seller.reinstated",
]);
const USER_EVENT_TYPES = new Set<string>([
  UserDomainEventTypes.USER_DELETED,
  UserDomainEventTypes.USER_RESTORED,
]);
const HANDLED_EVENT_TYPES = new Set([...SELLER_EVENT_TYPES, ...USER_EVENT_TYPES]);

function peekEventType(rawValue: string | null): string | null {
  if (!rawValue) return null;
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      "eventType" in parsed &&
      typeof parsed.eventType === "string"
    ) {
      return parsed.eventType;
    }
  } catch {
    return null;
  }
  return null;
}

async function routePoison(
  rawValue: string | null,
  errorMessage: string,
  context: SubscribeMessageContext,
  eventType: string | null,
): Promise<void> {
  const dedupeKey = `${context.topic}:${context.partition}:${context.offset}`;
  await publishDeadLetterEvent({
    serviceName: "catalog-service",
    eventId: dedupeKey,
    eventType,
    failureStage: "consume",
    errorMessage,
    rawPayload: rawValue ?? "",
    ...(context.traceparent !== undefined ? { traceparent: context.traceparent } : {}),
    publish: eventBus
      ? (p) => {
          const bus = eventBus;
          return bus ? bus.publish(p) : Promise.resolve();
        }
      : async () => {
          logger.warn("Kafka unconfigured — poison message logged only", { eventType });
        },
    logger,
  });
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

/**
 * Handles one raw message on the shared domain-events topic.
 * Semantics (mirroring notification-service's consumer):
 *  - unknown eventType (other services' events) → ACK-skip, never DLQ
 *  - malformed payload for a HANDLED type → DLQ + ACK (poison)
 *  - duplicate delivery (dedup claim 11000) → ACK-skip
 *  - transient/processing failures → throw so Kafka redelivers
 */
export async function handleCatalogEventMessage(
  rawValue: string | null,
  context: SubscribeMessageContext,
): Promise<void> {
  const eventType = peekEventType(rawValue);

  if (!eventType) {
    await routePoison(rawValue, "Kafka message is not valid JSON or lacks eventType", context, null);
    return;
  }
  if (!HANDLED_EVENT_TYPES.has(eventType)) {
    logger.info("Skipping domain event not handled by catalog-service", {
      topic: context.topic,
      eventType,
    });
    return;
  }

  let raw: unknown;
  try {
    raw = rawValue ? JSON.parse(rawValue) : null;
  } catch {
    await routePoison(rawValue, "Kafka message is not valid JSON", context, eventType);
    return;
  }

  const eventId = context.key ?? `${context.topic}:${context.partition}:${context.offset}`;

  try {
    await withMongoTransaction(async (session) => {
      if (SELLER_EVENT_TYPES.has(eventType)) {
        const parsed = SellerDomainEventSchema.safeParse(raw);
        if (!parsed.success) {
          throw new Error(`Seller event failed schema validation: ${parsed.error.message}`);
        }
        await ProcessedEventRepository.claimProcessed(
          eventId,
          eventType,
          parsed.data.aggregateId,
          session,
        );
        await applySellerLifecycleEvent(session, parsed.data as TSellerDomainEvent);
        return;
      }

      if (eventType === UserDomainEventTypes.USER_DELETED) {
        const parsed = UserDeletedEventSchema.safeParse(raw);
        if (!parsed.success) throw new Error(`user.deleted failed schema validation: ${parsed.error.message}`);
        await ProcessedEventRepository.claimProcessed(eventId, eventType, parsed.data.aggregateId, session);
        await applyUserDeleted(session, parsed.data);
        return;
      }

      const parsed = UserRestoredEventSchema.safeParse(raw);
      if (!parsed.success) throw new Error(`user.restored failed schema validation: ${parsed.error.message}`);
      await ProcessedEventRepository.claimProcessed(eventId, eventType, parsed.data.aggregateId, session);
      await applyUserRestored(session, parsed.data);
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      logger.info("Duplicate domain event delivery skipped", { eventId, eventType });
      return;
    }
    // Schema failures inside the tx are poison (permanent) — DLQ + ACK.
    // Anything else (DB/transient) rethrows for redelivery.
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("failed schema validation")) {
      await routePoison(rawValue, message, context, eventType);
      return;
    }
    throw error;
  }

  triggerOutbox();
}

export async function startCatalogEventConsumer(): Promise<void> {
  if (!eventBus) {
    logger.warn("Kafka not configured — catalog event consumer will not start.");
    return;
  }
  await eventBus.subscribe({
    topic: KafkaTopics.DOMAIN_EVENTS,
    groupId: CONSUMER_GROUP_ID,
    handler: (rawValue, context) => handleCatalogEventMessage(rawValue, context),
  });
}
