import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { NextFunction, Request, Response } from "express";
import express from "express";

interface ReceivedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

test("gateway pipes the raw Stripe webhook body and blocks internal paths", async () => {
  const received: ReceivedRequest[] = [];
  const target = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      received.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          success: true,
          receivedBytes: body.length,
          receivedUtf8: body.toString("utf8"),
        }),
      );
    });
  });

  await new Promise<void>((resolve) =>
    target.listen(0, "127.0.0.1", resolve),
  );
  const targetPort = (target.address() as AddressInfo).port;

  // Config is read at module load; set order-service URL before importing the
  // gateway proxy registry.
  process.env.NODE_ENV = "test";
  process.env.IDENTITY_SERVICE_URL = "http://127.0.0.1:1";
  process.env.CATALOG_SERVICE_URL = "http://127.0.0.1:1";
  process.env.ORDER_SERVICE_URL = `http://127.0.0.1:${targetPort}`;
  const { registerProxies } = await import("../src/middlewares/proxy.js");
  const { requestIdMiddleware } = await import(
    "../src/middlewares/requestId.js"
  );

  const app = express();
  app.use(requestIdMiddleware);
  registerProxies(app);
  app.use(
    (
      err: { statusCode?: number; message?: string },
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      res.status(err.statusCode ?? 500).json({
        success: false,
        message: err.message ?? "Error",
      });
    },
  );

  const gateway = http.createServer(app);
  await new Promise<void>((resolve) =>
    gateway.listen(0, "127.0.0.1", resolve),
  );
  const gatewayPort = (gateway.address() as AddressInfo).port;

  try {
    const rawBody = JSON.stringify({
      id: "evt_test",
      object: "event",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_test", amount: 1000, currency: "usd" } },
    });

    const webhookRes = await fetch(
      `http://127.0.0.1:${gatewayPort}/order-service/api/v1/payments/webhook`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "stripe-signature": "t=123,v1=test-signature",
        },
        body: rawBody,
      },
    );
    assert.equal(webhookRes.status, 200);
    const webhookPayload = (await webhookRes.json()) as {
      success: boolean;
      receivedBytes: number;
      receivedUtf8: string;
    };
    assert.equal(webhookPayload.success, true);
    assert.equal(webhookPayload.receivedBytes, Buffer.byteLength(rawBody));
    assert.equal(webhookPayload.receivedUtf8, rawBody);

    const webhookRequest = received.find(
      (request) => request.url === "/api/v1/payments/webhook",
    );
    assert.ok(webhookRequest, "webhook must reach order-service");
    assert.equal(webhookRequest.method, "POST");
    assert.equal(
      webhookRequest.headers["stripe-signature"],
      "t=123,v1=test-signature",
    );
    assert.equal(webhookRequest.body.toString("utf8"), rawBody);
    assert.ok(webhookRequest.headers["x-request-id"]);

    const countBeforeBlocked = received.length;
    const blockedRes = await fetch(
      `http://127.0.0.1:${gatewayPort}/order-service/api/v1/internal/users/abc/status`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    assert.equal(blockedRes.status, 404);
    const blockedPayload = (await blockedRes.json()) as {
      success: boolean;
      message: string;
    };
    assert.equal(blockedPayload.success, false);
    assert.match(blockedPayload.message, /not found/i);
    assert.equal(received.length, countBeforeBlocked);
  } finally {
    gateway.closeAllConnections();
    target.closeAllConnections();
    await new Promise<void>((resolve) => gateway.close(() => resolve()));
    await new Promise<void>((resolve) => target.close(() => resolve()));
  }
});
