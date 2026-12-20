import { prisma } from "../lib/prisma.js";
import type { PrismaTransaction } from "../types/database.types.js";
import { AdminInviteStatus } from "../generated/prisma/enums.js";

/**
 * Admin invite data access.
 *
 * Persisted in PostgreSQL (not Redis) because invites are an audit trail — who
 * invited, when, and the status history all matter.
 *
 * Only the sha256 hash of the invite token is stored; the raw token exists only
 * in the emailed link (same discipline as refresh tokens).
 */

export async function create(
  data: {
    email: string;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  },
  tx?: PrismaTransaction,
): Promise<{ id: string }> {
  const client = tx ?? prisma;

  return client.adminInvite.create({
    data: {
      email: data.email,
      tokenHash: data.tokenHash,
      invitedById: data.invitedById,
      expiresAt: data.expiresAt,
    },
    select: { id: true },
  });
}

export async function findByTokenHash(tokenHash: string) {
  return prisma.adminInvite.findUnique({
    where: { tokenHash },
  });
}

/**
 * Re-invite semantics: revoke every still-PENDING invite for the email before
 * inserting the replacement, all within the caller's transaction.
 */
export async function revokePendingByEmail(
  email: string,
  tx?: PrismaTransaction,
): Promise<number> {
  const client = tx ?? prisma;

  const result = await client.adminInvite.updateMany({
    where: { email, status: AdminInviteStatus.PENDING },
    data: { status: AdminInviteStatus.REVOKED },
  });

  return result.count;
}

/**
 * Single-use consumption. Filtering on `status: PENDING` inside `updateMany`
 * makes "consume" atomic: a second accept of the same token updates 0 rows
 * instead of creating a second admin account.
 */
export async function markConsumed(
  id: string,
  consumedById: string,
  tx?: PrismaTransaction,
): Promise<boolean> {
  const client = tx ?? prisma;

  const result = await client.adminInvite.updateMany({
    where: { id, status: AdminInviteStatus.PENDING },
    data: {
      status: AdminInviteStatus.CONSUMED,
      consumedAt: new Date(),
      consumedById,
    },
  });

  return result.count === 1;
}
