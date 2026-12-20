import { BadRequestError, ForbiddenError } from "@nexus/errors";
import { prisma } from "../../lib/prisma.js";
import { emitDomainEvent } from "@nexus/kafka";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { UserDomainEventTypes } from "@nexus/event-contracts";
import * as UserRepository from "../../repositories/user.js";
import * as AddressRepository from "../../repositories/shippingAddress.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import {
  type AccountStatusDTO,
  type UserResponseDTO,
} from "./user.dto.js";
import { toAddressSnapshotDTO } from "../addresses/address.dto.js";
import { revokeAllRefreshTokens } from "../../repositories/refreshToken.js";
import {
  ADMIN_RESTORE_WINDOW_MS,
  OWNER_RESTORE_WINDOW_MS,
} from "../../constant/accountRestore.js";
import { UserRoles } from "../../generated/prisma/enums.js";
import type { PrismaTransaction } from "../../types/database.types.js";

/**
 * User record operations (read / soft delete / anonymize / restore / admin
 * suspension). Account *creation* lives with the role modules that own the
 * registration surface — see `modules/{customer,seller,admin}` and the shared
 * `provisionAccount`.
 */

async function getUserById(id: string): Promise<UserResponseDTO | null> {
  return UserRepository.findUserById(id);
}

async function getUserByEmail(
  email: string,
): Promise<UserResponseDTO | null> {
  return UserRepository.findUserByEmail(email);
}

/**
 * Fresh account-state + default-address snapshot for signed internal callers
 * (catalog-service shop gating, order-service checkout). Includes deleted
 * accounts so callers can tell "missing" from "deleted".
 */
async function getAccountStatus(id: string): Promise<AccountStatusDTO | null> {
  const user = await UserRepository.findUserByIdIncludingDeleted(id);
  if (!user) {
    return null;
  }
  const defaultAddress = await AddressRepository.findDefault(id);
  return {
    userId: user.id,
    emailVerifiedAt: user.emailVerifiedAt,
    suspendedAt: user.suspendedAt,
    deletedAt: user.deletedAt,
    shippingAddress: defaultAddress
      ? toAddressSnapshotDTO(defaultAddress)
      : null,
  };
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
      oldValues: { role: user.role },
      newValues: { deletedAt: deletedAt.toISOString(), deletedBy },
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

/**
 * Permanent removal anonymizes personal data instead of deleting the row, so
 * audit history and order/payment references keep the stable user id. Only a
 * soft-deleted account can be anonymized; the original email is released at
 * this point (a new registration may reuse it only after this explicit,
 * SUPER_ADMIN-only action).
 */
async function hardDeleteUser(id: string, actorId: string): Promise<void> {
  const user = await UserRepository.findUserByIdIncludingDeleted(id);
  if (!user) {
    throw new BadRequestError("User not found", "id");
  }
  if (!user.deletedAt) {
    throw new BadRequestError(
      "Account must be deleted before permanent removal",
      "id",
    );
  }

  await prisma.$transaction(async (tx) => {
    await UserRepository.anonymizeUser(id, tx);

    await writeAuditLog(tx, {
      actorId,
      action: "USER_HARD_DELETED",
      targetId: id,
      targetType: "User",
      oldValues: { role: user.role },
      newValues: { anonymized: true },
    });
  });

  await revokeAllRefreshTokens(id);
}

async function restoreUser(
  id: string,
  actorId: string,
  byAdmin: boolean,
): Promise<UserResponseDTO> {
  const user = await UserRepository.findUserByIdIncludingDeleted(id);
  if (!user) {
    throw new BadRequestError("User not found", "id");
  }
  if (!user.deletedAt) {
    throw new BadRequestError("Account is not deleted", "id");
  }

  if (byAdmin) {
    const deadline = new Date(
      new Date(user.deletedAt).getTime() + ADMIN_RESTORE_WINDOW_MS,
    );
    if (new Date() > deadline) {
      throw new BadRequestError("Restore window expired", "id");
    }
  } else {
    if (user.deletedBy === "ADMIN") {
      throw new BadRequestError(
        "Admin-deleted accounts cannot be restored by the owner",
        "id",
      );
    }
    const deadline = new Date(
      new Date(user.deletedAt).getTime() + OWNER_RESTORE_WINDOW_MS,
    );
    if (new Date() > deadline) {
      throw new BadRequestError("Restore window expired", "id");
    }
  }

  const restored = await prisma.$transaction(async (tx) => {
    const next = await UserRepository.restoreUser(id, tx);

    await writeAuditLog(tx, {
      actorId,
      action: "USER_RESTORED",
      targetId: id,
      targetType: "User",
      newValues: { email: next.email, role: next.role },
    });

    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.USER_RESTORED,
      aggregateId: id,
      payload: { userId: id, email: next.email },
    });

    return next;
  });

  triggerOutbox();
  return restored;
}

function assertCanModerateAccount(
  target: UserResponseDTO,
  actorId: string,
  actorRole: UserRoles,
  action: "suspend" | "reinstate",
): void {
  if (target.id === actorId) {
    throw new ForbiddenError(`You cannot ${action} your own account`);
  }
  const targetHoldsAdminRole = target.role.some(
    (role) => role === UserRoles.ADMIN || role === UserRoles.SUPER_ADMIN,
  );
  if (targetHoldsAdminRole && actorRole !== UserRoles.SUPER_ADMIN) {
    throw new ForbiddenError(
      `Only a SUPER_ADMIN can ${action} an administrator account`,
    );
  }
}

async function suspendUser(
  id: string,
  actorId: string,
  actorRole: UserRoles,
  reason: string,
): Promise<UserResponseDTO> {
  const user = await UserRepository.findUserByIdIncludingDeleted(id);
  if (!user || user.deletedAt) {
    throw new BadRequestError("User not found", "id");
  }

  assertCanModerateAccount(user, actorId, actorRole, "suspend");

  if (user.suspendedAt) {
    return user;
  }

  const suspendedAt = new Date();
  const trimmedReason = reason.trim();
  if (!trimmedReason) {
    throw new BadRequestError("Suspension reason is required", "reason");
  }

  await prisma.$transaction(async (tx) => {
    await UserRepository.suspendUser(id, trimmedReason, tx, suspendedAt);

    await writeAuditLog(tx, {
      actorId,
      action: "USER_SUSPENDED",
      targetId: id,
      targetType: "User",
      newValues: {
        suspendedAt: suspendedAt.toISOString(),
        suspensionReason: trimmedReason,
      },
      metadata: { suspensionReason: trimmedReason },
    });

    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.USER_SUSPENDED,
      aggregateId: id,
      payload: {
        userId: id,
        email: user.email,
        suspendedAt: suspendedAt.toISOString(),
        suspensionReason: trimmedReason,
      },
    });
  });

  // Suspended accounts may not keep active sessions.
  await revokeAllRefreshTokens(id);
  triggerOutbox();

  const updated = await UserRepository.findUserByIdIncludingDeleted(id);
  if (!updated) {
    throw new BadRequestError("User not found", "id");
  }
  return updated;
}

async function reinstateUser(
  id: string,
  actorId: string,
  actorRole: UserRoles,
): Promise<UserResponseDTO> {
  const user = await UserRepository.findUserByIdIncludingDeleted(id);
  if (!user || user.deletedAt) {
    throw new BadRequestError("User not found", "id");
  }

  assertCanModerateAccount(user, actorId, actorRole, "reinstate");

  if (!user.suspendedAt) {
    return user;
  }

  const reinstated = await prisma.$transaction(async (tx) => {
    const next = await UserRepository.reinstateUser(id, tx);

    await writeAuditLog(tx, {
      actorId,
      action: "USER_REINSTATED",
      targetId: id,
      targetType: "User",
      oldValues: {
        suspendedAt: user.suspendedAt,
        suspensionReason: user.suspensionReason,
      },
      newValues: { suspendedAt: null, suspensionReason: null },
    });

    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.USER_REINSTATED,
      aggregateId: id,
      payload: { userId: id, email: user.email },
    });

    return next;
  });

  triggerOutbox();
  return reinstated;
}

/** Emit an audit entry inside an existing transaction (used by auth flows). */
export async function writeUserAudit(
  tx: PrismaTransaction,
  input: Parameters<typeof writeAuditLog>[1],
): Promise<void> {
  await writeAuditLog(tx, input);
}

export const UserService = {
  getUserById,
  getUserByEmail,
  getAccountStatus,
  deleteUser,
  hardDeleteUser,
  restoreUser,
  suspendUser,
  reinstateUser,
};
