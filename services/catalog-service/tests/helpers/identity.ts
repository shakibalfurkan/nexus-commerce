import { vi } from "vitest";

export interface MockIdentityAddress {
  id: string;
  label: string | null;
  recipientName: string;
  phone: string;
  street: string;
  apartment: string | null;
  city: string;
  state: string | null;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface MockIdentityStatus {
  userId: string;
  emailVerifiedAt: string | null;
  suspendedAt: string | null;
  deletedAt: string | null;
  shippingAddress: MockIdentityAddress | null;
}

export interface IdentityStatusCall {
  userId: string;
  url: URL;
  method: string;
  headers: Headers;
}

type Handler = (
  userId: string,
  url: URL,
  init: RequestInit | undefined,
) => Response | Promise<Response>;

export interface IdentityMock {
  calls: IdentityStatusCall[];
  setAccount(
    userId: string,
    override: Partial<MockIdentityStatus> | null,
  ): IdentityMock;
  setHandler(handler: Handler | null): IdentityMock;
  setFailure(mode: "network" | "http503" | "malformed"): IdentityMock;
  reset(): void;
  restore(): void;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Mocks catalog-service's outbound signed identity account-status call.
 * By default every account is verified, active and has no default address.
 */
export function installIdentityMock(): IdentityMock {
  const calls: IdentityStatusCall[] = [];
  const overrides = new Map<string, Partial<MockIdentityStatus> | null>();
  let handler: Handler | null = null;

  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url,
    );
    const match = url.pathname.match(
      /^\/api\/v1\/internal\/users\/([^/]+)\/status$/,
    );
    if (!match) {
      throw new Error(`Unexpected fetch URL in test: ${url.toString()}`);
    }
    const userId = decodeURIComponent(match[1]!);
    calls.push({
      userId,
      url,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
    });

    if (handler) return handler(userId, url, init);

    const override = overrides.has(userId) ? overrides.get(userId) : {};
    if (override === null) {
      return jsonResponse(
        { success: false, statusCode: 404, message: "User not found", data: null },
        404,
      );
    }
    const base: MockIdentityStatus = {
      userId,
      emailVerifiedAt: new Date().toISOString(),
      suspendedAt: null,
      deletedAt: null,
      shippingAddress: null,
    };
    return jsonResponse({
      success: true,
      statusCode: 200,
      message: "Account status retrieved successfully",
      data: { ...base, ...override },
    });
  });

  const mock: IdentityMock = {
    calls,
    setAccount(userId, override) {
      overrides.set(userId, override);
      return mock;
    },
    setHandler(next) {
      handler = next;
      return mock;
    },
    setFailure(mode) {
      if (mode === "network") {
        handler = () => {
          throw new TypeError("fetch failed");
        };
      } else if (mode === "http503") {
        handler = () =>
          jsonResponse(
            { success: false, statusCode: 503, message: "Unavailable", data: null },
            503,
          );
      } else {
        handler = () =>
          jsonResponse({ success: true, data: { userId: "wrong" } });
      }
      return mock;
    },
    reset() {
      calls.length = 0;
      overrides.clear();
      handler = null;
    },
    restore() {
      spy.mockRestore();
    },
  };

  return mock;
}
