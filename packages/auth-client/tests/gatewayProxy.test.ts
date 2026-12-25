import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGatewayProxyHandler } from "../src/server/gatewayProxy";

interface CapturedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("dashboard gateway proxy handler", () => {
  let gatewayServer: Server;
  let proxyServer: Server;
  let gatewayPort = 0;
  let proxyPort = 0;
  const captured: CapturedRequest[] = [];

  beforeAll(async () => {
    gatewayServer = createServer(async (req: IncomingMessage, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk as Uint8Array));
      captured.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Set-Cookie", [
        "seller_access=abc; Path=/; HttpOnly; SameSite=Lax",
        "seller_refresh=def; Path=/; HttpOnly; SameSite=Lax",
      ]);
      res.end(
        JSON.stringify({
          success: true,
          statusCode: 200,
          message: "ok",
          data: { id: "u1", email: "seller@example.com" },
        }),
      );
    });
    gatewayPort = await listen(gatewayServer);

    const handler = createGatewayProxyHandler({
      gatewayUrl: `http://127.0.0.1:${gatewayPort}`,
      clientType: "seller-web",
      hmacSecret: "shared-secret",
      routePrefix: "/api",
      trustPlatformHeaders: true,
    });
    proxyServer = createServer((req, res) => {
      void handler(req, res);
    });
    proxyPort = await listen(proxyServer);
  });

  afterAll(async () => {
    await close(proxyServer);
    await close(gatewayServer);
  });

  it("matches the route prefix only at a path segment boundary", async () => {
    const response = await fetch(
      `http://127.0.0.1:${proxyPort}/apifoo/identity-service/api/v1/users/me`,
    );
    expect(response.status).toBe(200);
    expect(captured.at(-1)?.url).toBe(
      "/apifoo/identity-service/api/v1/users/me",
    );

    await fetch(`http://127.0.0.1:${proxyPort}/api?x=1`);
    expect(captured.at(-1)?.url).toBe("/?x=1");
  });

  it("forwards auth context, overrides surface and relays all Set-Cookie headers", async () => {
    const response = await fetch(
      `http://127.0.0.1:${proxyPort}/api/identity-service/api/v1/sellers/login`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://seller.localhost:5173",
          Cookie: "seller_refresh=existing",
          "X-Client-Type": "admin-web",
          "X-Request-ID": "req-123",
          "X-Forwarded-For": "10.0.0.1",
          "X-Real-IP": "203.0.113.9",
          "X-Nexus-Client-IP-Signature": "spoofed",
        },
        body: JSON.stringify({ email: "seller@example.com", password: "x" }),
      },
    );

    const body = (await response.json()) as {
      data: { email: string };
    };
    expect(response.status).toBe(200);
    expect(body.data.email).toBe("seller@example.com");
    expect(response.headers.get("cache-control")).toBe("no-store");

    const setCookies = response.headers.getSetCookie();
    expect(setCookies).toHaveLength(2);
    expect(setCookies[0]).toContain("seller_access=abc");
    expect(setCookies[1]).toContain("seller_refresh=def");

    const upstream = captured.at(-1);
    expect(upstream?.url).toBe("/identity-service/api/v1/sellers/login");
    expect(upstream?.method).toBe("POST");
    expect(upstream?.body).toBe(
      JSON.stringify({ email: "seller@example.com", password: "x" }),
    );
    expect(upstream?.headers.origin).toBe("http://seller.localhost:5173");
    expect(upstream?.headers.cookie).toBe("seller_refresh=existing");
    expect(upstream?.headers["x-client-type"]).toBe("seller-web");
    expect(upstream?.headers["x-request-id"]).toBe("req-123");
    expect(upstream?.headers["x-nexus-client-ip"]).toBe("203.0.113.9");
    expect(upstream?.headers["x-nexus-client-ip-signature"]).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(upstream?.headers["x-forwarded-for"]).toBeUndefined();
  });
});
