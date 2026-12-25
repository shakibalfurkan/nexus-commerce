import crypto from "crypto";
import jwt from "jsonwebtoken";
import config from "../config/index.js";
import { redis } from "../lib/redis.js";
import logger from "../utils/logger.js";
import { generateToken } from "../utils/token/generateToken.js";
import type { buildJwtPayload } from "../utils/token/buildJwtPayload.js";
import {
  ABSOLUTE_SESSION_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
} from "../constant/session.js";
import { hashSha256Hex } from "@nexus/service-kit";
import { identityKeys } from "../utils/identityKeys.js";

/**
 * Redis-backed refresh token store (replaces the Postgres RefreshToken table).
 *
 * Key design: `identity:refresh:<credentialId>:<familyId>`
 * Value:      JSON {
 *               tokenHash:        sha256(currentToken),
 *               familyCreatedAt:  epoch ms of the first token in the family,
 *               surface:          frontend surface this session belongs to,
 *               previousTokenHash / previousRotatedAt: the immediately
 *                                 rotated token, kept for the grace window
 *             }
 * TTL:        until the token expires, capped by the family's absolute
 *             lifetime (30 days from family creation) — rotation can shorten
 *             the remaining TTL, never extend the session.
 *
 * Only the CURRENT token of a family is stored, so family-based revocation is
 * deleting a single key.
 */

/** Parsed refresh-token family record. */
export interface RefreshTokenState {
  tokenHash: string;
  familyCreatedAt: number;
  surface?: string;
  previousTokenHash?: string;
  previousRotatedAt?: number;
}

export function hashRefreshToken(token: string): string {
  return hashSha256Hex(token);
}

const signRefreshToken = (
  payload: ReturnType<typeof buildJwtPayload>,
  familyId: string,
): string =>
  generateToken(
    { ...payload, tokenType: "refresh", familyId },
    config.jwt.refresh_token_secret,
    config.jwt.refresh_token_expires_in,
    payload.surface,
  );

const buildStoredValue = (
  token: string,
  familyCreatedAt: number,
  surface: string,
  previous?: { tokenHash: string; rotatedAt: number },
): string =>
  JSON.stringify({
    tokenHash: hashRefreshToken(token),
    familyCreatedAt,
    surface,
    ...(previous
      ? {
          previousTokenHash: previous.tokenHash,
          previousRotatedAt: previous.rotatedAt,
        }
      : {}),
  });

// Atomic compare-hash-then-overwrite for rotation: only succeeds if the stored
// hash still equals the hash of the token being rotated. Two concurrent
// refresh attempts on the same family cannot both win — the loser gets 0 and
// is treated as token reuse (same atomicity concern as the sliding-window
// rate limiter).
const ROTATE_SCRIPT = `
local current = redis.call("GET", KEYS[1])
if not current then return 0 end
local ok, parsed = pcall(cjson.decode, current)
if not ok or parsed.tokenHash ~= ARGV[1] then return 0 end
redis.call("SET", KEYS[1], ARGV[2], "EX", tonumber(ARGV[3]))
return 1
`;

export async function issueRefreshToken(
  payload: ReturnType<typeof buildJwtPayload>,
  credentialId: string,
  familyId?: string,
): Promise<{ token: string; familyId: string }> {
  const family = familyId ?? crypto.randomUUID();
  const token = signRefreshToken(payload, family);
  const familyCreatedAt = Date.now();
  const ttl = Math.min(REFRESH_TOKEN_TTL_SECONDS, ABSOLUTE_SESSION_TTL_SECONDS);

  await redis.set(
    identityKeys.refreshToken(credentialId, family),
    buildStoredValue(token, familyCreatedAt, payload.surface),
    "EX",
    ttl,
  );

  return { token, familyId: family };
}

export async function findRefreshTokenState(
  credentialId: string,
  familyId: string,
): Promise<RefreshTokenState | null> {
  const raw = await redis.get(identityKeys.refreshToken(credentialId, familyId));
  if (!raw) {
    return null; // expired (past TTL) or already revoked
  }

  try {
    const parsed = JSON.parse(raw) as {
      tokenHash?: string;
      familyCreatedAt?: number;
      createdAt?: string;
      surface?: string;
      previousTokenHash?: string;
      previousRotatedAt?: number;
    };
    if (!parsed.tokenHash) {
      return null;
    }

    // Rows written before absolute sessions existed only carry `createdAt`;
    // use it as the family start so an in-flight session is not extended.
    const familyCreatedAt =
      typeof parsed.familyCreatedAt === "number"
        ? parsed.familyCreatedAt
        : Date.parse(parsed.createdAt ?? "") || Date.now();

    return {
      tokenHash: parsed.tokenHash,
      familyCreatedAt,
      ...(typeof parsed.surface === "string"
        ? { surface: parsed.surface }
        : {}),
      ...(parsed.previousTokenHash
        ? { previousTokenHash: parsed.previousTokenHash }
        : {}),
      ...(typeof parsed.previousRotatedAt === "number"
        ? { previousRotatedAt: parsed.previousRotatedAt }
        : {}),
    };
  } catch {
    logger.warn(
      `[RefreshTokenRepo] Corrupt value at refresh key — treating as revoked`,
      { credentialId, familyId },
    );
    return null;
  }
}

export async function rotateRefreshToken(
  credentialId: string,
  familyId: string,
  expectedTokenHash: string,
  payload: ReturnType<typeof buildJwtPayload>,
  familyCreatedAt: number,
): Promise<{ token: string; familyId: string } | null> {
  const remainingSeconds = Math.floor(
    (familyCreatedAt + ABSOLUTE_SESSION_TTL_SECONDS * 1000 - Date.now()) / 1000,
  );
  if (remainingSeconds <= 0) {
    return null; // absolute session lifetime reached
  }

  const token = signRefreshToken(payload, familyId);
  const ttl = Math.min(REFRESH_TOKEN_TTL_SECONDS, remainingSeconds);
  const rotatedAt = Date.now();

  const result = (await redis.eval(
    ROTATE_SCRIPT,
    1,
    identityKeys.refreshToken(credentialId, familyId),
    expectedTokenHash,
    buildStoredValue(token, familyCreatedAt, payload.surface, {
      tokenHash: expectedTokenHash,
      rotatedAt,
    }),
    String(ttl),
  )) as number;

  if (result !== 1) {
    return null; // key gone, or another refresh already rotated the family
  }

  return { token, familyId };
}

export async function revokeTokenFamily(
  credentialId: string,
  familyId: string,
): Promise<void> {
  await redis.del(identityKeys.refreshToken(credentialId, familyId));
}

export async function revokeAllRefreshTokens(credentialId: string): Promise<void> {
  const pattern = identityKeys.refreshTokenFamilyPattern(credentialId);
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(
      cursor,
      "MATCH",
      pattern,
      "COUNT",
      100,
    );
    cursor = next;
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } while (cursor !== "0");
}

export async function revokeRefreshToken(
  token: string | undefined,
  expectedSurface?: string,
): Promise<void> {
  try {
    const decoded = jwt.decode(token ?? "") as
      | { id?: string; familyId?: string; surface?: string }
      | null;

    if (!decoded?.id || !decoded.familyId) {
      return; // undecodable token — nothing stored under a reconstructable key
    }

    // Logout only revokes a token minted for this surface; another dashboard's
    // session must survive even if its token is presented to the wrong route.
    if (expectedSurface && decoded.surface !== expectedSurface) {
      return;
    }

    await redis.del(identityKeys.refreshToken(decoded.id, decoded.familyId));
  } catch (err) {
    logger.warn(
      `[RefreshTokenRepo] Failed to decode refresh token during revocation`,
      { error: err instanceof Error ? err.message : String(err) },
    );
  }
}
