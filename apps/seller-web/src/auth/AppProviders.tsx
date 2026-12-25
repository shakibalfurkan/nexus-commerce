import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { Toaster } from "sonner";
import {
  createAuthClient,
  useAuthSession,
  type AuthClient,
} from "@nexus/auth-client";
import type { UserResponse } from "@nexus/contracts";
import { env } from "../../env";

export const CURRENT_USER_QUERY_KEY = ["auth", "user"] as const;

interface AuthContextValue {
  auth: AuthClient;
  queryClient: QueryClient;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth must be used inside AppProviders");
  }
  return value;
}

export function useCurrentUser() {
  const { auth } = useAuth();
  const status = useAuthSession(auth, (state) => state.status);
  return useQuery({
    queryKey: CURRENT_USER_QUERY_KEY,
    queryFn: () => auth.fetchMe(),
    enabled: status === "authenticated",
    staleTime: 30_000,
    retry: false,
  });
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: false,
            refetchOnWindowFocus: false,
          },
          mutations: { retry: false },
        },
      }),
  );
  const [auth] = useState(() =>
    createAuthClient({ clientType: env.VITE_CLIENT_TYPE }),
  );

  useEffect(() => {
    const unsubscribe = auth.store.subscribe((state, previous) => {
      if (state.status === "authenticated" && state.user) {
        if (
          previous.user &&
          previous.user.id !== state.user.id &&
          previous.status === "authenticated"
        ) {
          queryClient.clear();
        }
        queryClient.setQueryData<UserResponse>(
          CURRENT_USER_QUERY_KEY,
          state.user,
        );
        return;
      }
      if (
        state.status === "unauthenticated" &&
        previous.status !== "unauthenticated"
      ) {
        queryClient.clear();
      }
    });

    void auth.hydrate();

    return unsubscribe;
  }, [auth, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ auth, queryClient }}>
        {children}
        <Toaster richColors position="top-right" />
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
