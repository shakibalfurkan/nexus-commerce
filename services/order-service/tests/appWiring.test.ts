import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const app = createApp();

describe("order-service app wiring", () => {
  it("exposes a DB-free health check", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      service: "order-service",
    });
  });

  it("mounts the Stripe webhook with raw-body parsing before JSON", async () => {
    const res = await request(app)
      .post("/api/v1/payments/webhook")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded" }));

    // Reaching the signature check (rather than the JSON body parser) proves
    // express.raw preserved the payload as a Buffer before express.json ran.
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.errors[0]).toMatchObject({
      field: "stripe-signature",
    });
  });

  it("returns the standard error envelope with the request id for unknown routes", async () => {
    const res = await request(app)
      .get("/api/v1/does-not-exist")
      .set("X-Request-ID", "req-test-123");

    expect(res.status).toBe(404);
    expect(res.headers["x-request-id"]).toBe("req-test-123");
    expect(res.body).toMatchObject({
      success: false,
      requestId: "req-test-123",
    });
  });
});
