import { ApiError } from "./apiError.js";

export interface ApiClientOptions {
  /** Defaults to same-origin /api rewrites configured in each frontend. */
  baseUrl?: string;
  /** Optional per-surface header, e.g. X-Client-Type. */
  clientType?: string;
}

export interface ApiResponse<T> {
  data: T;
  status: number;
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = options.baseUrl ?? "/api";

  return async function apiFetch<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<ApiResponse<T>> {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (options.clientType) headers.set("X-Client-Type", options.clientType);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      credentials: "same-origin",
      headers,
    });

    const text = await response.text();
    const body: unknown = text ? JSON.parse(text) : undefined;

    if (!response.ok) {
      const message =
        typeof body === "object" &&
        body !== null &&
        "message" in body &&
        typeof body.message === "string"
          ? body.message
          : `API request failed with status ${response.status}`;
      throw new ApiError(message, response.status, body);
    }

    return { data: body as T, status: response.status };
  };
}
