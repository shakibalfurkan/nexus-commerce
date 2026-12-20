import type {
  IdempotencyKey,
  Prisma,
} from "../generated/prisma/client.js";
import { prisma, type PrismaTransactionClient } from "../lib/prisma.js";

export type IdempotencyScopeValue = "CHECKOUT" | "ADMIN_REFUND";

export async function findByKey(
  userId: string,
  scope: IdempotencyScopeValue,
  keyHash: string,
  tx?: PrismaTransactionClient,
): Promise<IdempotencyKey | null> {
  const db = tx ?? prisma;
  return db.idempotencyKey.findUnique({
    where: {
      userId_scope_keyHash: { userId, scope, keyHash },
    },
  });
}

export interface CreateIdempotencyRecord {
  userId: string;
  scope: IdempotencyScopeValue;
  keyHash: string;
  requestHash: string;
  statusCode: number;
  responseBody: Prisma.InputJsonValue;
}

export async function create(
  tx: PrismaTransactionClient,
  data: CreateIdempotencyRecord,
): Promise<IdempotencyKey> {
  return tx.idempotencyKey.create({ data });
}
