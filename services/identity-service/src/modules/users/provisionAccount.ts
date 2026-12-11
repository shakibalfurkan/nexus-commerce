import { ConflictError, InternalServerError } from "@nexus/errors";
import { prisma } from "../../lib/prisma.js";
import { emitDomainEvent } from "@nexus/kafka";
import { triggerOutbox } from "../../events/outboxPoller.js";
import { UserDomainEventTypes } from "@nexus/event-contracts";
import type { UserRoles } from "../../generated/prisma/enums.js";
import type { PrismaTransaction } from "../../types/database.types.js";
import * as UserRepository from "../../repositories/user.js";
import { writeAuditLog } from "../../repositories/auditLog.js";
import type { UserResponseDTO } from "./user.dto.js";

export interface ProvisionAccountInput {
  id: string;
  email: string;
  password?: string;
  role: UserRoles;
  actorId: string;
  firstName: string;
  lastName: string;
  phone?: string;
  avatar?: string;
  ipAddress?: string;
  userAgent?: string;
  /** Overrides the USER_CREATED audit action (e.g. SUPER_ADMIN_BOOTSTRAPPED). */
  auditAction?: string;
  createRoleProfile: (tx: PrismaTransaction) => Promise<unknown>;
}

export async function provisionAccount(
  input: ProvisionAccountInput,
): Promise<UserResponseDTO> {
  const existingById = await UserRepository.findUserByIdIncludingDeleted(
    input.id,
  );
  if (existingById) {
    return existingById;
  }

  const emailExists = await UserRepository.existsByEmailIncludingDeleted(
    input.email,
  );

  if (emailExists) {
    throw new ConflictError(
      "A user with this email address already exists",
      "email",
    );
  }

  const userId = await prisma.$transaction(async (tx) => {
    await UserRepository.createUser(
      {
        id: input.id,
        email: input.email,
        password: input.password as string,
        role: input.role,
        firstName: input.firstName,
        lastName: input.lastName,
        ...(input.phone ? { phone: input.phone } : {}),
        ...(input.avatar ? { avatar: input.avatar } : {}),
      },
      tx,
    );

    await input.createRoleProfile(tx);

    await writeAuditLog(tx, {
      actorId: input.actorId,
      action: input.auditAction ?? "USER_CREATED",
      targetId: input.id,
      targetType: "User",
      newValues: {
        email: input.email,
        role: input.role,
        firstName: input.firstName,
        lastName: input.lastName,
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });

    await emitDomainEvent(tx, {
      eventType: UserDomainEventTypes.USER_REGISTERED,
      aggregateId: input.id,
      payload: {
        userId: input.id,
        email: input.email,
        role: input.role,
        firstName: input.firstName,
        lastName: input.lastName,
        createdAt: new Date().toISOString(),
      },
    });

    return input.id;
  });

  triggerOutbox();

  const user = await UserRepository.findUserById(userId);

  if (!user) {
    throw new InternalServerError("Account provisioning failed");
  }

  return user;
}
