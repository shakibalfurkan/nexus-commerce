import { createAuthClient } from "@nexus/auth-client";
import { env } from "../../../env";

export const authClient = createAuthClient({
  clientType: env.VITE_CLIENT_TYPE,
});
