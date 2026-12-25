import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { UserResponse } from "@nexus/contracts";
import { createAuthClient } from "../src/authClient";

interface MockResponse {
  status: number;
  body: unknown;
}

interface GatewayCall {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
}

interface TestGateway {
  baseUrl: string;
  calls: GatewayCall[];
  close(): Promise<void>;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

async function startGateway(
  responder: (call: GatewayCall) => MockResponse,
): Promise<TestGateway> {
  const calls: GatewayCall[] = [];
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) {
      // drain request body
    }
    const call: GatewayCall = {
      method: req.method ?? "GET",
      url: req.url ?? "/",
      headers: req.headers,
    };
    calls.push(call);
    const response = responder(call);
    res.statusCode = response.status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(response.body));
  });
  const port = await listen(server);
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    calls,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

const user: UserResponse = {
  id: "user-1",
  email: "seller@example.com",
  name: "Seller One",
  avatar: null,
  role: ["CUSTOMER", "SELLER"],
  emailVerifiedAt: "2026-01-01T00:00:00.000Z",
  termsAcceptedAt: "2026-01-01T00:00:00.000Z",
  marketingConsentAt: null,
  suspendedAt: null,
  suspensionReason: null,
  lastLoginAt: null,
  deletedAt: null,
  deletedBy: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function envelope(data: unknown): unknown {
  return { success: true, statusCode: 200, message: "ok", data };
}

function errorEnvelope(message: string): unknown {
  return { success: false, message, errors: [] };
}

const gateways: TestGateway[] = [];

async function gateway(
  responder: (call: GatewayCall) => MockResponse,
): Promise<TestGateway> {
  const instance = await startGateway(responder);
  gateways.push(instance);
  return instance;
}

afterEach(async () => {
  await Promise.all(gateways.splice(0).map((instance) => instance.close()));
});

describe("auth client hydrate and session boundaries", () => {
  it("hydrates an authenticated session and forces the surface header", async () => {
    const server = await gateway((call) => {
      if (call.url.endsWith("/sellers/refresh-token")) {
        return { status: 200, body: envelope({ role: ["SELLER"] }) };
      }
      if (call.url.endsWith("/users/me")) {
        return { status: 200, body: envelope(user) };
      }
      return { status: 404, body: errorEnvelope("Not found") };
    });
    const client = createAuthClient({
      clientType: "seller-web",
      baseUrl: server.baseUrl,
    });

    await client.hydrate();

    expect(client.store.getState().status).toBe("authenticated");
    expect(client.store.getState().user?.id).toBe(user.id);
    expect(
      server.calls.every(
        (call) => call.headers["x-client-type"] === "seller-web",
      ),
    ).toBe(true);
  });

  it("ends the session when refresh itself is rejected with 401", async () => {
    const server = await gateway((call) => {
      if (call.url.endsWith("/admins/refresh-token")) {
        return { status: 401, body: errorEnvelope("Refresh token revoked") };
      }
      return { status: 404, body: errorEnvelope("Not found") };
    });
    const client = createAuthClient({
      clientType: "admin-web",
      baseUrl: server.baseUrl,
    });

    await client.hydrate();

    expect(client.store.getState().status).toBe("unauthenticated");
    expect(server.calls).toHaveLength(1);
    expect(server.calls[0]?.headers["x-client-type"]).toBe("admin-web");
  });

  it.each([
    ["409 refresh race", 409, "Session was just refreshed"],
    ["500 server failure", 500, "Internal error"],
    ["429 rate limit", 429, "Too many requests"],
  ])(
    "does not sign out on a non-401 refresh failure: %s",
    async (_name, refreshStatus, refreshMessage) => {
      const server = await gateway((call) => {
        if (call.url.endsWith("/sellers/refresh-token")) {
          return { status: refreshStatus, body: errorEnvelope(refreshMessage) };
        }
        if (call.url.endsWith("/users/me")) {
          return { status: 401, body: errorEnvelope("Unauthorized") };
        }
        return { status: 404, body: errorEnvelope("Not found") };
      });
      const client = createAuthClient({
        clientType: "seller-web",
        baseUrl: server.baseUrl,
      });

      await client.hydrate();

      expect(client.store.getState().status).toBe("error");
      expect(client.store.getState().user).toBeNull();
    },
  );

  it("ends the local session when logout returns 401", async () => {
    const server = await gateway(() => ({
      status: 401,
      body: errorEnvelope("Session already ended"),
    }));
    const client = createAuthClient({
      clientType: "admin-web",
      baseUrl: server.baseUrl,
    });
    client.store.getState().setAuthenticated(user);

    await client.logout();

    expect(client.store.getState().status).toBe("unauthenticated");
    expect(client.store.getState().user).toBeNull();
  });
});
