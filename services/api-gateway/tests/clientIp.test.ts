import test, { after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { AddressInfo } from "node:net";
import type { NextFunction, Request, Response } from "express";

process.env.NODE_ENV = "test";
process.env.CLIENT_IP_HMAC_SECRET = "gateway-test-secret";

let receivedHeaders: http.IncomingHttpHeaders | undefined;
const target = http.createServer((req, res) => {
  receivedHeaders = req.headers;
  res.writeHead(200, {
    "content-type": "application/json",
    "cache-control": "public, max-age=300",
  });
  res.end(JSON.stringify({ success: true }));
});
await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
const targetPort = (target.address() as AddressInfo).port;

process.env.IDENTITY_SERVICE_URL = `http://127.0.0.1:${targetPort}`;
process.env.CATALOG_SERVICE_URL = `http://127.0.0.1:${targetPort}`;
process.env.ORDER_SERVICE_URL = `http://127.0.0.1:${targetPort}`;

const {
  signClientIp,
  verifySignedClientIp,
  CLIENT_IP_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
} = await import("../src/utils/clientIp.js");
const { registerProxies } = await import("../src/middlewares/proxy.js");
const { requestIdMiddleware } = await import("@nexus/service-kit");

const secret = "gateway-test-secret";

const app = express();
app.set("trust proxy", 1);
app.use(requestIdMiddleware);
registerProxies(app);
app.use(
  (
    err: { statusCode?: number; message?: string },
    _req: Request,
    res: Response,
    _next: NextFunction,
  ) => {
    res.status(err.statusCode ?? 500).json({ success: false });
  },
);
const gateway = http.createServer(app);
await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
const gatewayPort = (gateway.address() as AddressInfo).port;

after(async () => {
  gateway.closeAllConnections();
  target.closeAllConnections();
  await new Promise<void>((resolve) => gateway.close(() => resolve()));
  await new Promise<void>((resolve) => target.close(() => resolve()));
});

test("verifies valid signed client IP and rejects tampering or staleness", () => {
  const now = 1_800_000_000_000;
  const headers = {
    [CLIENT_IP_HEADER]: "203.0.113.9",
    [CLIENT_IP_TIMESTAMP_HEADER]: String(now),
    [CLIENT_IP_SIGNATURE_HEADER]: signClientIp("203.0.113.9", now, secret),
  };

  assert.deepEqual(
    verifySignedClientIp(
      headers,
      { hmac_secret: secret, max_skew_ms: 60_000 },
      now + 1000,
    ),
    { ok: true, ip: "203.0.113.9" },
  );

  assert.deepEqual(
    verifySignedClientIp(
      { ...headers, [CLIENT_IP_HEADER]: "198.51.100.7" },
      { hmac_secret: secret, max_skew_ms: 60_000 },
      now,
    ),
    { ok: false, reason: "invalid-signature" },
  );

  assert.deepEqual(
    verifySignedClientIp(
      headers,
      { hmac_secret: secret, max_skew_ms: 60_000 },
      now + 120_000,
    ),
    { ok: false, reason: "stale" },
  );

  assert.deepEqual(
    verifySignedClientIp(
      { [CLIENT_IP_HEADER]: "203.0.113.9" },
      { hmac_secret: secret, max_skew_ms: 60_000 },
      now,
    ),
    { ok: false, reason: "incomplete" },
  );
});

test("gateway forwards only the resolved canonical client IP", async () => {
  const now = Date.now();
  const signedRes = await fetch(
    `http://127.0.0.1:${gatewayPort}/identity-service/api/v1/users/me`,
    {
      headers: {
        "x-forwarded-for": "1.2.3.4",
        [CLIENT_IP_HEADER]: "203.0.113.9",
        [CLIENT_IP_TIMESTAMP_HEADER]: String(now),
        [CLIENT_IP_SIGNATURE_HEADER]: signClientIp("203.0.113.9", now, secret),
      },
    },
  );
  assert.equal(signedRes.status, 200);
  assert.equal(receivedHeaders?.["x-forwarded-for"], "203.0.113.9");
  assert.equal(receivedHeaders?.[CLIENT_IP_HEADER], undefined);
  assert.equal(receivedHeaders?.[CLIENT_IP_TIMESTAMP_HEADER], undefined);
  assert.equal(receivedHeaders?.[CLIENT_IP_SIGNATURE_HEADER], undefined);

  const spoofedRes = await fetch(
    `http://127.0.0.1:${gatewayPort}/identity-service/api/v1/users/me`,
    {
      headers: {
        "x-forwarded-for": "1.2.3.4",
        [CLIENT_IP_HEADER]: "203.0.113.9",
        [CLIENT_IP_TIMESTAMP_HEADER]: String(now),
        [CLIENT_IP_SIGNATURE_HEADER]: "0".repeat(64),
      },
    },
  );
  assert.equal(spoofedRes.status, 200);
  assert.notEqual(receivedHeaders?.["x-forwarded-for"], "203.0.113.9");
  assert.notEqual(receivedHeaders?.["x-forwarded-for"], "1.2.3.4");
  assert.equal(receivedHeaders?.["x-forwarded-for"], "127.0.0.1");
  assert.equal(receivedHeaders?.[CLIENT_IP_HEADER], undefined);

  const directSpoof = await fetch(
    `http://127.0.0.1:${gatewayPort}/identity-service/api/v1/users/me`,
    {
      headers: {
        "x-forwarded-for": "1.2.3.4",
        "x-real-ip": "5.6.7.8",
        "x-vercel-forwarded-for": "9.10.11.12",
      },
    },
  );
  assert.equal(directSpoof.status, 200);
  assert.equal(receivedHeaders?.["x-forwarded-for"], "127.0.0.1");
});

test("gateway never caches auth or authenticated responses", async () => {
  const loginRes = await fetch(
    `http://127.0.0.1:${gatewayPort}/identity-service/api/v1/customers/login`,
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  );
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.headers.get("cache-control"), "no-store");

  const cookieRes = await fetch(
    `http://127.0.0.1:${gatewayPort}/catalog-service/api/v1/products`,
    { headers: { cookie: "seller_refresh=abc" } },
  );
  assert.equal(cookieRes.status, 200);
  assert.equal(cookieRes.headers.get("cache-control"), "no-store");

  const bearerRes = await fetch(
    `http://127.0.0.1:${gatewayPort}/order-service/api/v1/orders`,
    { headers: { authorization: "Bearer token" } },
  );
  assert.equal(bearerRes.status, 200);
  assert.equal(bearerRes.headers.get("cache-control"), "no-store");

  const publicRes = await fetch(
    `http://127.0.0.1:${gatewayPort}/catalog-service/api/v1/products`,
  );
  assert.equal(publicRes.status, 200);
  assert.equal(publicRes.headers.get("cache-control"), "public, max-age=300");
});
