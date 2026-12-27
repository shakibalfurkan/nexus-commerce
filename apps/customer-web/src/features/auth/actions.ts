"use server";

import {
  API_PATHS,
  becomeSellerSchema,
  emptyResponseSchema,
  err,
  forgotPasswordSchema,
  loginSchema,
  ok,
  registerPayloadSchema,
  resetPasswordPayloadSchema,
  restoreRequestSchema,
  restoreVerifySchema,
  sessionUserSchema,
  userResponseSchema,
  verifyEmailSchema,
  authSessionResponseSchema,
  validationErrorFromZod,
  type ForgotPasswordInput,
  type LoginInput,
  type RegistrationInput,
  type ResetPasswordFormInput,
  type RestoreRequestInput,
  type RestoreVerifyInput,
  type Result,
  type SessionUser,
  type UserResponse,
  type VerifyEmailInput,
} from "@nexus/contracts";
import {
  clearSessionCookies,
  setSessionCookies,
} from "@/lib/server/authCookies";
import { env } from "@/env";
import { signedClientIpHeaders } from "@/lib/server/clientIp";
import { gatewayRequest } from "@/lib/server/gateway";
import {
  readSessionCookieTokens,
  refreshStorefrontTokens,
  requireAccessToken,
} from "./server/serverAuth";

function sellerLoginUrl(): string {
  const base = env.NEXT_PUBLIC_SELLER_APP_URL.replace(/\/+$/, "");
  return `${base}/login?from=become-seller`;
}

function sessionUserFromSession(session: {
  id: string;
  email: string;
  role: SessionUser["role"];
}): SessionUser {
  return sessionUserSchema.parse({
    id: session.id,
    email: session.email,
    role: session.role,
  });
}

export async function loginAction(
  input: LoginInput,
): Promise<Result<SessionUser>> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return err(validationErrorFromZod(parsed.error, 400));
  }

  const result = await gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.customers.login,
      body: parsed.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    authSessionResponseSchema,
  );

  if (!result.ok) return result;

  await setSessionCookies({
    accessToken: result.data.accessToken,
    refreshToken: result.data.refreshToken,
  });

  return ok(sessionUserFromSession(result.data));
}

export async function registerAction(
  input: RegistrationInput,
): Promise<Result<SessionUser>> {
  const parsed = registerPayloadSchema.safeParse(input);
  if (!parsed.success) {
    return err(validationErrorFromZod(parsed.error, 400));
  }

  const result = await gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.customers.register,
      body: parsed.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    authSessionResponseSchema,
  );

  if (!result.ok) return result;

  await setSessionCookies({
    accessToken: result.data.accessToken,
    refreshToken: result.data.refreshToken,
  });

  return ok(sessionUserFromSession(result.data));
}

export async function logoutAction(): Promise<Result<null>> {
  const tokens = await readSessionCookieTokens();

  let result: Result<null> = ok(null);
  if (tokens.refreshToken || tokens.accessToken) {
    result = await gatewayRequest(
      {
        method: "POST",
        path: API_PATHS.customers.logout,
        body: tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {},
        ...(tokens.accessToken ? { accessToken: tokens.accessToken } : {}),
        clientIpHeaders: await signedClientIpHeaders(),
      },
      emptyResponseSchema,
    );
  }

  // Even if the upstream call failed transiently the browser session must not
  // keep credentials locally. An already-invalid token is not an error.
  await clearSessionCookies();

  if (!result.ok && result.error.status !== 401) return result;
  return ok(null);
}

export async function resendEmailVerificationAction(): Promise<Result<null>> {
  const tokenResult = await requireAccessToken();
  if (!tokenResult.ok) return tokenResult;

  return gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.users.resendEmail,
      body: {},
      accessToken: tokenResult.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    emptyResponseSchema,
  );
}

export async function verifyEmailAction(
  input: VerifyEmailInput,
): Promise<Result<UserResponse>> {
  const parsed = verifyEmailSchema.safeParse(input);
  if (!parsed.success) return err(validationErrorFromZod(parsed.error, 400));

  const tokenResult = await requireAccessToken();
  if (!tokenResult.ok) return tokenResult;

  return gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.users.verifyEmail,
      body: parsed.data,
      accessToken: tokenResult.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    userResponseSchema,
  );
}

export async function forgotPasswordAction(
  input: ForgotPasswordInput,
): Promise<Result<null>> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return err(validationErrorFromZod(parsed.error, 400));

  return gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.auth.forgotPassword,
      body: parsed.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    emptyResponseSchema,
  );
}

export async function resetPasswordAction(
  input: ResetPasswordFormInput,
): Promise<Result<null>> {
  const parsed = resetPasswordPayloadSchema.safeParse(input);
  if (!parsed.success) return err(validationErrorFromZod(parsed.error, 400));

  const result = await gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.auth.resetPassword,
      body: parsed.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    emptyResponseSchema,
  );

  if (!result.ok) return result;

  // Resetting a password revokes every refresh family server-side; remove the
  // local storefront cookies as well so the browser cannot keep a stale session.
  await clearSessionCookies();
  return ok(null);
}

export async function requestRestoreAction(
  input: RestoreRequestInput,
): Promise<Result<null>> {
  const parsed = restoreRequestSchema.safeParse(input);
  if (!parsed.success) return err(validationErrorFromZod(parsed.error, 400));

  return gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.auth.requestRestore,
      body: parsed.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    emptyResponseSchema,
  );
}

export async function verifyRestoreAction(
  input: RestoreVerifyInput,
): Promise<Result<null>> {
  const parsed = restoreVerifySchema.safeParse(input);
  if (!parsed.success) return err(validationErrorFromZod(parsed.error, 400));

  return gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.auth.verifyRestore,
      body: parsed.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    emptyResponseSchema,
  );
}

export async function becomeSellerAction(input: {
  acceptSellerTerms: boolean;
}): Promise<Result<{ user: UserResponse; redirectTo: string }>> {
  const parsed = becomeSellerSchema.safeParse(input);
  if (!parsed.success) return err(validationErrorFromZod(parsed.error, 400));

  const tokenResult = await requireAccessToken();
  if (!tokenResult.ok) return tokenResult;

  const result = await gatewayRequest(
    {
      method: "POST",
      path: API_PATHS.customers.becomeSeller,
      body: parsed.data,
      accessToken: tokenResult.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    userResponseSchema,
  );

  if (!result.ok) return result;

  // Best-effort refresh: the old access token predates the new SELLER role.
  // A 409 race or transient refresh failure must never fail become-seller; the
  // authoritative role list is read from /users/me below.
  const { refreshToken } = await readSessionCookieTokens();
  let accessToken = tokenResult.data;
  if (refreshToken) {
    const refreshed = await refreshStorefrontTokens(refreshToken);
    if (refreshed.ok) {
      accessToken = refreshed.data.accessToken;
    } else if (refreshed.error.status === 401) {
      // The refresh family is dead, so do not leave stale credentials behind.
      // Become-seller still succeeds; the user is redirected to sign in again.
      await clearSessionCookies();
    }
  }

  const me = await gatewayRequest(
    {
      method: "GET",
      path: API_PATHS.users.me,
      accessToken,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    userResponseSchema,
  );

  return ok({
    user: me.ok ? me.data : result.data,
    redirectTo: sellerLoginUrl(),
  });
}

export async function deleteAccountAction(): Promise<Result<null>> {
  const tokenResult = await requireAccessToken();
  if (!tokenResult.ok) return tokenResult;

  const result = await gatewayRequest(
    {
      method: "DELETE",
      path: API_PATHS.users.me,
      accessToken: tokenResult.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    emptyResponseSchema,
  );

  if (!result.ok) return result;

  await clearSessionCookies();
  return ok(null);
}

export async function getSessionAction(): Promise<Result<UserResponse>> {
  const tokenResult = await requireAccessToken();
  if (!tokenResult.ok) return tokenResult;

  return gatewayRequest(
    {
      method: "GET",
      path: API_PATHS.users.me,
      accessToken: tokenResult.data,
      clientIpHeaders: await signedClientIpHeaders(),
    },
    userResponseSchema,
  );
}
