import crypto from "crypto";
import { z } from "zod";
import { AuthValidation } from "../modules/auth/auth.validation.js";
import { emailField } from "../modules/users/profileFields.js";
import { UserRoles } from "../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import config from "../config/index.js";
import logger from "../utils/logger.js";
import { hashPassword } from "../utils/passwordHandler.js";
import { provisionAccount } from "../modules/users/provisionAccount.js";
import * as UserRepository from "../repositories/user.js";
import { isPrismaUniqueViolation } from "@nexus/shared-utils";

/**
 * A problem the operator must fix (bad/missing env, conflicting account).
 * Retrying the bootstrap cannot solve it, so the retry loop fails fast.
 */
class SuperAdminConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SuperAdminConfigError";
  }
}

const nameField = (fallback: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((value) => value || fallback);

const envSchema = z.object({
  email: emailField,
  password: AuthValidation.passwordSchema,
  firstName: nameField("Super"),
  lastName: nameField("Admin"),
});

export interface SuperAdminEnv {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

/**
 * Phase A: validate env vars only when a bootstrap is actually needed.
 * Throws with the concrete field errors instead of a generic message.
 */
export function validateSuperAdminEnv(): SuperAdminEnv {
  const raw = {
    email: config.super_admin_email,
    password: config.super_admin_password,
    firstName: config.super_admin_first_name,
    lastName: config.super_admin_last_name,
  };

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new SuperAdminConfigError(
      `No active SUPER_ADMIN exists and SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD are not set or invalid (${details})`,
    );
  }
  return parsed.data;
}

/**
 * Only *active* super admins count: a soft-deleted account cannot log in, so
 * treating it as present would lock every admin out of the system.
 */
export async function hasSuperAdmin(): Promise<boolean> {
  const count = await prisma.user.count({
    where: { role: { has: UserRoles.SUPER_ADMIN }, deletedAt: null },
  });
  return count > 0;
}

function isSuperAdminOnly(roles: readonly UserRoles[]): boolean {
  return roles.length === 1 && roles.includes(UserRoles.SUPER_ADMIN);
}

export async function createSuperAdmin(env: SuperAdminEnv): Promise<void> {
  // Include soft-deleted rows: the email unique constraint spans them, so a
  // deleted credential would otherwise surface as a raw P2002 here.
  const existing = await UserRepository.findUserByEmailIncludingDeleted(
    env.email,
  );

  if (existing) {
    if (existing.isDeleted) {
      throw new SuperAdminConfigError(
        "SUPER_ADMIN_EMAIL belongs to a soft-deleted account; restore that account or point SUPER_ADMIN_EMAIL at a different address",
      );
    }

    const roles = existing.role ?? [];
    if (isSuperAdminOnly(roles)) {
      logger.info(
        "SUPER_ADMIN already exists for SUPER_ADMIN_EMAIL; skipping creation.",
      );
      return;
    }

    throw new SuperAdminConfigError(
      `SUPER_ADMIN_EMAIL belongs to an existing ${roles.join(",")} credential; aborting (admin identities hold SUPER_ADMIN only)`,
    );
  }

  const passwordHash = await hashPassword(
    env.password,
    config.bcrypt_salt_round,
  );
  const id = crypto.randomUUID();

  try {
    // Single transaction: user row + audit entry + user.registered event.
    // Passing the pre-hashed password keeps hashing at the boundary.
    await provisionAccount({
      id,
      email: env.email,
      password: passwordHash,
      role: UserRoles.SUPER_ADMIN,
      actorId: "system",
      firstName: env.firstName,
      lastName: env.lastName,
      auditAction: "SUPER_ADMIN_BOOTSTRAPPED",
      createRoleProfile: async () => undefined,
    });
  } catch (err) {
    // Another instance may have created the same account between our lookup
    // and the insert; converge instead of failing startup.
    if (isPrismaUniqueViolation(err)) {
      const again = await UserRepository.findUserByEmailIncludingDeleted(
        env.email,
      );
      if (
        again &&
        !again.isDeleted &&
        again.role.includes(UserRoles.SUPER_ADMIN)
      ) {
        return;
      }
    }
    throw err instanceof Error ? err : new Error(String(err));
  }
}

export async function bootstrapSuperAdminWithRetry(): Promise<void> {
  if (await hasSuperAdmin()) {
    logger.info("SUPER_ADMIN already exists; skipping bootstrap.");
    return;
  }

  const env = validateSuperAdminEnv();
  const maxAttempts = 5;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await createSuperAdmin(env);
      return;
    } catch (err) {
      // Configuration conflicts are permanent — do not burn 5 retries on them.
      if (err instanceof SuperAdminConfigError) throw err;

      logger.error(
        `Super admin bootstrap attempt ${attempt}/${maxAttempts} failed`,
        err,
      );

      if (attempt === maxAttempts) {
        throw err instanceof Error ? err : new Error(String(err));
      }
      await new Promise<void>((resolve) =>
        setTimeout(resolve, 1000 * 2 ** (attempt - 1)),
      );
    }
  }
}
