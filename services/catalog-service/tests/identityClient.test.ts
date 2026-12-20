import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/utils/logger.js", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  IdentityClient,
  resetIdentityCircuitBreaker,
} from "../src/lib/identityClient.js";

const userId = "11111111-1111-4111-8111-111111111111";
const SIGNING_SECRET = "test-internal-secret";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    success: true,
    statusCode: 200,
    message: "Account status retrieved successfully",
    data: {
      userId,
      emailVerifiedAt: "2026-01-03T00:00:00.000Z",
      suspendedAt: null,
      deletedAt: null,
      shippingAddress: {
        id: "22222222-2222-4222-8222-222222222222",
        label: "Home",
        recipientName: "Ada Lovelace",
        phone: "+15551234567",
        street: "1 Analytical Engine Way",
        apartment: null,
        city: "London",
        state: null,
        postalCode: "SW1A 1AA",
        country: "GB",
        isDefault: true,
      },
      ...overrides,
    },
  };
}

describe("IdentityClient", () => {
  let fetchMock: ReturnType<typeof vi.spyOn<typeof globalThis, "fetch">>;

  beforeEach(() => {
    resetIdentityCircuitBreaker();
    fetchMock = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    resetIdentityCircuitBreaker();
    fetchMock.mockRestore();
    vi.clearAllMocks();
  });

  it("sends a signed GET request and validates the account-status response", async () => {
    const response = validPayload();
    fetchMock.mockResolvedValueOnce(jsonResponse(response));

    const result = await IdentityClient.getAccountStatus(userId);

    expect(result).toEqual(response.data);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    const path = `/api/v1/internal/users/${userId}/status`;
    expect(String(url)).toBe(`http://identity.test${path}`);
    expect(init?.method).toBe("GET");
    const headers = init?.headers as Record<string, string>;
    const timestamp = headers["x-internal-timestamp"]!;
    expect(timestamp).toMatch(/^\d+$/);
    const expectedSignature = crypto
      .createHmac("sha256", SIGNING_SECRET)
      .update(`GET:${path}:${timestamp}:{}`)
      .digest("hex");
    expect(headers["x-internal-signature"]).toBe(expectedSignature);
  });

  it("retries retryable network, 5xx and 429 failures up to three attempts", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(jsonResponse({ message: "unavailable" }, 503))
      .mockResolvedValueOnce(jsonResponse(validPayload()));

    const result = await IdentityClient.getAccountStatus(userId);

    expect(result.userId).toBe(userId);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: "rate limited" }, 429))
      .mockResolvedValueOnce(jsonResponse({ message: "unavailable" }, 502))
      .mockResolvedValueOnce(jsonResponse({ message: "unavailable" }, 500));

    await expect(
      IdentityClient.getAccountStatus(userId),
    ).rejects.toMatchObject({
      statusCode: 503,
      field: "IDENTITY_UNAVAILABLE",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry non-retryable 4xx responses, malformed JSON, invalid shape or mismatched user", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 404));
    await expect(
      IdentityClient.getAccountStatus(userId),
    ).rejects.toMatchObject({ statusCode: 503, field: "IDENTITY_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(
      new Response("not-json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      IdentityClient.getAccountStatus(userId),
    ).rejects.toMatchObject({ statusCode: 503, field: "IDENTITY_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: true, data: {} }));
    await expect(
      IdentityClient.getAccountStatus(userId),
    ).rejects.toMatchObject({ statusCode: 503, field: "IDENTITY_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(validPayload({ userId: "33333333-3333-4333-8333-333333333333" })),
    );
    await expect(
      IdentityClient.getAccountStatus(userId),
    ).rejects.toMatchObject({ statusCode: 503, field: "IDENTITY_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("opens the circuit after five consecutive retryable lookup failures and then fast-fails without fetching", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ message: "unavailable" }, 503),
    );

    for (let i = 0; i < 5; i++) {
      await expect(
        IdentityClient.getAccountStatus(userId),
      ).rejects.toMatchObject({
        statusCode: 503,
        field: "IDENTITY_UNAVAILABLE",
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(15);

    await expect(
      IdentityClient.getAccountStatus(userId),
    ).rejects.toMatchObject({ statusCode: 503, field: "IDENTITY_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(15);

    // A reset returns it to CLOSED so the dependency can be tried again.
    resetIdentityCircuitBreaker();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse(validPayload()));
    await expect(IdentityClient.getAccountStatus(userId)).resolves.toMatchObject({
      userId,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
