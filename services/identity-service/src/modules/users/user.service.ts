import { prisma } from "../../lib/prisma.js";
import { BadRequestError } from "@nexus/errors";
import { emitDomainEvent } from "@nexus/kafka";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { UserDomainEventTypes } from "@nexus/event-contracts";
import type { UserResponseDTO } from "./user.dto.js";
import * as UserRepository from "../../repositories/user.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import { revokeAllRefreshTokens } from "../../repositories/refreshToken.js";
import {
  ADMIN_RESTORE_WINDOW_MS,
  OWNER_RESTORE_WINDOW_MS,
} from "../../constant/accountRestore.js";

/**
 * User record operations (read / soft delete / hard delete / restore).
 * Account *creation* lives with the role modules that own the profile shape —
 * see `modules/{customer,seller,admin}` and the shared `provisionAccount`.
 */

async function getUserById(id: string): Promise<UserResponseDTO | null> {
  return UserRepository.findUserById(id);
}

async function getUserByEmail(
  email: string,
): Promise<UserResponseDTO | null> {
  return UserRepository.findUserByEmail(email);
}

async function deleteUser(id: string, actorId: string): Promise<void> {
  const user = await UserRepository.findUserById(id);
  if (!user) {
    throw new BadRequestError("User not found", "id");
  }

  const deletedBy = actorId === id ? "SELF" : "ADMIN";
  const deletedAt = new Date();

  await prisma.$transaction(async (tx) => {
    await UserRepository.softDeleteUser(id, deletedBy, tx);

    await writeAuditLog(tx, {
      actorId,
      action: "USER_DELETED",
      targetId: id,
      targetType: "User",
      oldValues: { email: user.email, role: user.role } as any,
    });

    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.USER_DELETED,
      aggregateId: id,
      payload: {
        userId: id,
        email: user.email,
        deletedAt: deletedAt.toISOString(),
        deletedBy,
      },
    });
  });

  // The DB transaction cannot cover Redis; revoke after the delete commits so
  // a deleted account can never keep a live refresh family.
  await revokeAllRefreshTokens(id);
  triggerOutbox();
}

async function hardDeleteUser(
  id: string,
  actorId: string,
): Promise<void> {
  const user = await UserRepository.findUserById(id);
  if (!user) {
    throw new BadRequestError("User not found", "id");
  }

  await prisma.$transaction(async (tx) => {
    await UserRepository.hardDeleteUser(id, tx);

    await writeAuditLog(tx, {
      actorId,
      action: "USER_HARD_DELETED",
      targetId: id,
      targetType: "User",
      oldValues: { email: user.email, role: user.role } as any,
    });
  });

  await revokeAllRefreshTokens(id);
}

async function restoreUser(
  id: string,
  actorId: string,
): Promise<UserResponseDTO> {
  const raw = await prisma.user.findUnique({ where: { id } });
  if (!raw) {
    throw new BadRequestError("User not found", "id");
  }
  if (!raw.deletedAt) {
    throw new BadRequestError("Account is not restorable", "id");
  }

  const graceMs =
    raw.deletedBy === "ADMIN" ? ADMIN_RESTORE_WINDOW_MS : OWNER_RESTORE_WINDOW_MS;
  const deadline = new Date(raw.deletedAt.getTime() + graceMs);
  if (new Date() > deadline) {
    throw new BadRequestError("Restore window expired", "id");
  }

  const user = await UserRepository.restoreUser(id);

  await writeAuditLog(prisma, {
    actorId,
    action: "USER_RESTORED",
    targetId: id,
    targetType: "User",
    newValues: { email: user.email, role: user.role } as any,
  });

  await prisma.$transaction(async (tx) => {
    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.USER_RESTORED,
      aggregateId: id,
      payload: { userId: id, email: user.email },
    });
  });
  triggerOutbox();

  return user;
}

export const UserService = {
  getUserById,
  getUserByEmail,
  deleteUser,
  hardDeleteUser,
  restoreUser,
};
