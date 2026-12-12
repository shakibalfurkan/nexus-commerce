import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SubscribeMessageContext } from "@nexus/kafka";

const { routePoisonMessage } = vi.hoisted(() => ({
  routePoisonMessage: vi.fn(async () => undefined),
}));

vi.mock("../src/services/dlq.js", () => ({ routePoisonMessage }));

import { handleDomainEventMessage } from "../src/events/domainEventConsumer.js";
import type { NotificationService } from "../src/services/notificationService.js";

const context = {
  topic: "domain-events",
  partition: 0,
  offset: "1",
  key: "k",
  headers: {},
} as SubscribeMessageContext;

beforeEach(() => {
  routePoisonMessage.mockClear();
});

function stubService(processEvent = vi.fn(async () => ({ status: "skipped" as const, reason: "unhandled" as const }))) {
  return { processEvent } as unknown as NotificationService;
}

describe("handleDomainEventMessage unknown-event handling", () => {
  it("ACK-skips a well-formed event type this service does not handle (no DLQ)", async () => {
    const service = stubService();
    const raw = JSON.stringify({
      eventType: "product.created",
      aggregateId: "64b7f0c2a1b2c3d4e5f60718",
      payload: { productId: "64b7f0c2a1b2c3d4e5f60718" },
    });

    await expect(handleDomainEventMessage(service, raw, context)).resolves.toBeUndefined();
    expect(routePoisonMessage).not.toHaveBeenCalled();
    expect(service.processEvent).not.toHaveBeenCalled();
  });

  it("routes a malformed HANDLED event type to the DLQ", async () => {
    const service = stubService();
    const raw = JSON.stringify({
      eventType: "user.registered",
      aggregateId: "not-a-uuid",
      payload: { bogus: true },
    });

    await handleDomainEventMessage(service, raw, context);
    expect(routePoisonMessage).toHaveBeenCalledOnce();
  });

  it("routes non-JSON payloads to the DLQ", async () => {
    const service = stubService();

    await handleDomainEventMessage(service, "not-json{{{", context);
    expect(routePoisonMessage).toHaveBeenCalledOnce();
  });
});
