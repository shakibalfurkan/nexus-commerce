import axios, {
  type AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from "axios";
import {
  API_PATHS,
  CLIENT_TYPES,
  type AdminInviteAcceptInput,
  type AdminInviteAcceptPayload,
  type AdminInviteCreateInput,
  type ClientType,
  type CreatedInvite,
  type InviteValidation,
  type LoginInput,
  type LoginPayload,
  type RefreshResponse,
  type RegistrationInput,
  type RegistrationPayload,
  type UserResponse,
  acceptedInviteSchema,
  adminInviteAcceptPayloadSchema,
  adminInviteCreateSchema,
  createdInviteSchema,
  inviteValidationSchema,
  loginSchema,
  refreshResponseSchema,
  registerPayloadSchema,
  sessionUserSchema,
  userResponseSchema,
  type AcceptedInvite,
} from "@nexus/contracts";
import { AuthApiError, normalizeAxiosError } from "./errors";
import { shouldSkipRefresh } from "./refreshPolicy";
import { createSessionStore, type SessionStore } from "./sessionStore";

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _nexusRetried?: boolean;
}

export interface AuthClientOptions {
  clientType: ClientType;
  baseUrl?: string;
  onSessionChange?: () => void;
}

export interface AuthClient {
  readonly clientType: ClientType;
  readonly store: SessionStore;
  readonly api: AxiosInstance;
  hydrate(): Promise<void>;
  ensureSession(): Promise<void>;
  login(input: LoginInput): Promise<UserResponse>;
  register(input: RegistrationInput): Promise<UserResponse>;
  logout(): Promise<void>;
  fetchMe(): Promise<UserResponse>;
  verifyEmail(otp: string): Promise<UserResponse>;
  resendEmail(): Promise<void>;
  forgotPassword(email: string): Promise<void>;
  resetPassword(input: {
    resetToken: string;
    newPassword: string;
    confirmPassword?: string;
  }): Promise<void>;
  requestRestore(email: string): Promise<void>;
  verifyRestore(email: string, otp: string): Promise<void>;
  validateInvite(token: string): Promise<InviteValidation>;
  acceptInvite(
    token: string,
    input: AdminInviteAcceptInput,
  ): Promise<AcceptedInvite>;
  createInvite(input: AdminInviteCreateInput): Promise<CreatedInvite>;
  endLocalSession(): void;
}

const responseData = (body: unknown): unknown => {
  if (typeof body !== "object" || body === null || !("data" in body)) {
    throw new AuthApiError({
      status: 502,
      message: "The server returned an unexpected response.",
      code: "INVALID_RESPONSE",
      fieldErrors: {},
    });
  }
  return (body as { data: unknown }).data;
};

const asLoginPayload = (input: LoginInput): LoginPayload =>
  loginSchema.parse(input);

const asRegistrationPayload = (input: RegistrationInput): RegistrationPayload =>
  registerPayloadSchema.parse(input);

export function createAuthClient(options: AuthClientOptions): AuthClient {
  const baseURL = options.baseUrl ?? "/api";
  const clientType = options.clientType;
  const store = createSessionStore();

  const notifySessionChange = (): void => {
    options.onSessionChange?.();
  };

  const endLocalSession = (): void => {
    store.getState().setUnauthenticated();
    notifySessionChange();
  };

  const sharedHeaders = { "X-Client-Type": clientType };
  const refreshPath =
    clientType === CLIENT_TYPES.CUSTOMER
      ? API_PATHS.customers.refresh
      : clientType === CLIENT_TYPES.ADMIN
        ? API_PATHS.admins.refresh
        : API_PATHS.sellers.refresh;
  const logoutPath =
    clientType === CLIENT_TYPES.CUSTOMER
      ? API_PATHS.customers.logout
      : clientType === CLIENT_TYPES.ADMIN
        ? API_PATHS.admins.logout
        : API_PATHS.sellers.logout;

  /** No interceptors: used for public auth flows and the refresh call itself. */
  const bare = axios.create({
    baseURL,
    withCredentials: true,
    timeout: 15_000,
    headers: sharedHeaders,
  });
  bare.interceptors.request.use((config) => {
    config.headers.set("X-Client-Type", clientType);
    return config;
  });
  // Public auth endpoints still need envelope normalization, but never refresh:
  // a 401 from login/refresh/login-dependent call is a real failure.
  bare.interceptors.response.use(
    (response) => response,
    (error: AxiosError) => Promise.reject(normalizeAxiosError(error)),
  );

  const api = axios.create({
    baseURL,
    withCredentials: true,
    timeout: 15_000,
    headers: sharedHeaders,
  });

  let refreshInFlight: Promise<void> | null = null;

  async function performRefresh(): Promise<void> {
    let lastConflict: AuthApiError | null = null;

    // A 409 means another tab/request rotated the cookie first. The browser
    // cookie jar now holds the new token, so retrying the refresh is safe.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await bare.post(refreshPath, {});
        refreshResponseSchema.parse(responseData(response.data));
        return;
      } catch (error) {
        const normalized = normalizeAxiosError(error);
        if (normalized.status === 409) {
          lastConflict = normalized;
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          continue;
        }
        throw normalized;
      }
    }

    throw (
      lastConflict ??
      new AuthApiError({
        status: 409,
        message: "The session is refreshing. Please retry.",
        fieldErrors: {},
      })
    );
  }

  const REFRESH_LOCK_TIMEOUT_MS = 10_000;

  function refreshOnce(): Promise<void> {
    if (refreshInFlight) return refreshInFlight;

    const execute = async (): Promise<void> => {
      const locks =
        typeof navigator !== "undefined" ? navigator.locks : undefined;
      if (locks) {
        const controller = new AbortController();
        const timer = setTimeout(
          () => controller.abort(),
          REFRESH_LOCK_TIMEOUT_MS,
        );
        try {
          await locks.request(
            `nexus:auth-refresh:${clientType}`,
            { signal: controller.signal },
            async () => {
              // Only guard lock acquisition; performRefresh has its own axios timeout.
              clearTimeout(timer);
              await performRefresh();
            },
          );
          return;
        } catch (error) {
          if (controller.signal.aborted) {
            throw new AuthApiError({
              status: 0,
              message: "Session refresh timed out. Please try again.",
              code: "REFRESH_LOCK_TIMEOUT",
              fieldErrors: {},
            });
          }
          throw error;
        } finally {
          clearTimeout(timer);
        }
      }
      await performRefresh();
    };

    refreshInFlight = execute().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  api.interceptors.request.use((config) => {
    config.headers.set("X-Client-Type", clientType);
    return config;
  });

  api.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const original = error.config as RetryableRequestConfig | undefined;
      const status = error.response?.status;

      if (
        status !== 401 ||
        !original ||
        original._nexusRetried ||
        shouldSkipRefresh(original.url)
      ) {
        throw normalizeAxiosError(error);
      }

      original._nexusRetried = true;

      try {
        await refreshOnce();
      } catch (refreshError) {
        const normalized = normalizeAxiosError(refreshError);
        // Only a refresh rejected as unauthorized ends the session. Transient
        // failures (network, 429, 5xx) and the retryable 409 race must keep it.
        if (normalized.status === 401) {
          endLocalSession();
          throw normalized;
        }
        if (normalized.status === 409) {
          // Another tab may have just installed rotated cookies. The original
          // request is already marked retried, so a repeat 401 cannot loop.
          return api.request(original);
        }
        throw normalized;
      }

      return api.request(original);
    },
  );

  async function fetchMeRaw(): Promise<UserResponse> {
    const response = await api.get(API_PATHS.users.me);
    return userResponseSchema.parse(responseData(response.data));
  }

  async function fetchMe(): Promise<UserResponse> {
    const user = await fetchMeRaw();
    store.getState().setAuthenticated(user);
    return user;
  }

  const loginPath =
    clientType === CLIENT_TYPES.ADMIN
      ? API_PATHS.admins.login
      : API_PATHS.sellers.login;

  const registerPath =
    clientType === CLIENT_TYPES.SELLER
      ? API_PATHS.sellers.register
      : clientType === CLIENT_TYPES.CUSTOMER
        ? API_PATHS.customers.register
        : null;

  let hydratePromise: Promise<void> | null = null;

  function hydrate(): Promise<void> {
    if (!hydratePromise) {
      hydratePromise = hydrateInternal().finally(() => {
        hydratePromise = null;
      });
    }
    return hydratePromise;
  }

  async function hydrateInternal(): Promise<void> {
    store.getState().setLoading();
    let refreshConflict = false;

    try {
      await refreshOnce();
    } catch (error) {
      const normalized = normalizeAxiosError(error);
      if (normalized.status === 401) {
        store.getState().setUnauthenticated();
        notifySessionChange();
        return;
      }
      if (normalized.status !== 409) {
        store.getState().setSessionError(normalized);
        return;
      }
      // A 409 means another tab/request rotated the refresh cookie first. The
      // browser jar should now hold the newer cookie, so continue to the
      // authoritative /users/me read instead of ending the session.
      refreshConflict = true;
    }

    try {
      const user = await fetchMeRaw();
      store.getState().setAuthenticated(user);
      notifySessionChange();
    } catch (error) {
      const normalized = normalizeAxiosError(error);
      if (normalized.status === 401 && !refreshConflict) {
        store.getState().setUnauthenticated();
      } else {
        // A failed read after a 409 race is retryable: another tab may still be
        // installing the rotated cookie. Never turn that into a sign-out.
        store.getState().setSessionError(normalized);
      }
      notifySessionChange();
    }
  }

  const client: AuthClient = {
    clientType,
    store,
    api,

    hydrate,

    async ensureSession() {
      if (store.getState().status === "loading") {
        await hydrate();
      }
    },

    async login(input) {
      const payload = asLoginPayload(input);
      const response = await bare.post(loginPath, payload);
      sessionUserSchema.parse(responseData(response.data));
      const me = await fetchMe();
      notifySessionChange();
      return me;
    },

    async register(input) {
      if (!registerPath) {
        throw new AuthApiError({
          status: 400,
          message: "Admin accounts are created through an invite only.",
          code: "REGISTRATION_DISABLED",
          fieldErrors: {},
        });
      }
      const payload = asRegistrationPayload(input);
      const response = await bare.post(registerPath, payload);
      sessionUserSchema.parse(responseData(response.data));
      const me = await fetchMe();
      notifySessionChange();
      return me;
    },

    async logout() {
      try {
        await bare.post(logoutPath, {});
      } catch (error) {
        const normalized = normalizeAxiosError(error);
        if (normalized.status === 401) {
          endLocalSession();
          return;
        }
        throw normalized;
      }
      endLocalSession();
    },

    fetchMe,

    async verifyEmail(otp) {
      const response = await api.post(API_PATHS.users.verifyEmail, { otp });
      const user = userResponseSchema.parse(responseData(response.data));
      store.getState().setAuthenticated(user);
      notifySessionChange();
      return user;
    },

    async resendEmail() {
      await api.post(API_PATHS.users.resendEmail, {});
    },

    async forgotPassword(email) {
      await bare.post(API_PATHS.auth.forgotPassword, { email });
    },

    async resetPassword(input) {
      const payload: { resetToken: string; newPassword: string } = {
        resetToken: input.resetToken,
        newPassword: input.newPassword,
      };
      await bare.post(API_PATHS.auth.resetPassword, payload);

      // The backend revoked every refresh family. Clear any cookies still in
      // the browser through logout's Set-Cookie clearing instructions.
      try {
        await bare.post(logoutPath, {});
      } catch {
        // Reset already succeeded; clearing local state must still happen.
      }
      endLocalSession();
    },

    async requestRestore(email) {
      await bare.post(API_PATHS.auth.requestRestore, { email });
    },

    async verifyRestore(email, otp) {
      await bare.post(API_PATHS.auth.verifyRestore, { email, otp });
    },

    async validateInvite(token) {
      const response = await bare.get(API_PATHS.admins.invite(token));
      return inviteValidationSchema.parse(responseData(response.data));
    },

    async acceptInvite(token, input) {
      const payload = adminInviteAcceptPayloadSchema.parse(input);
      const response = await bare.post(
        API_PATHS.admins.acceptInvite(token),
        payload,
      );
      return acceptedInviteSchema.parse(responseData(response.data));
    },

    async createInvite(input) {
      const payload = adminInviteCreateSchema.parse(input);
      const response = await api.post(API_PATHS.admins.invites, payload);
      return createdInviteSchema.parse(responseData(response.data));
    },

    endLocalSession,
  };

  return client;
}

// Re-export types used by app forms without exposing axios internals.
export type { AdminInviteAcceptPayload, InviteValidation, RefreshResponse };
