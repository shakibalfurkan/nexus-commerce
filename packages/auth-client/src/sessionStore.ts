import { create } from "zustand";
import type { UserResponse } from "@nexus/contracts";
import type { AuthApiError } from "./errors";

export type SessionStatus =
  | "loading"
  | "authenticated"
  | "unauthenticated"
  | "error";

export interface SessionState {
  status: SessionStatus;
  user: UserResponse | null;
  error: AuthApiError | null;
  setLoading(): void;
  setAuthenticated(user: UserResponse): void;
  setUnauthenticated(): void;
  setSessionError(error: AuthApiError): void;
}

/**
 * In-memory only. Never persisted and never holds an access token: the
 * dashboard session cookies are httpOnly and live on the backend origin.
 */
export function createSessionStore() {
  return create<SessionState>()((set) => ({
    status: "loading",
    user: null,
    error: null,
    setLoading: () => set({ status: "loading", error: null }),
    setAuthenticated: (user) =>
      set({ status: "authenticated", user, error: null }),
    setUnauthenticated: () =>
      set({ status: "unauthenticated", user: null, error: null }),
    setSessionError: (error) =>
      set({ status: "error", user: null, error }),
  }));
}

export type SessionStore = ReturnType<typeof createSessionStore>;
