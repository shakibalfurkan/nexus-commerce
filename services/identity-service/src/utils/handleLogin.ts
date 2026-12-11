import { UnauthorizedError } from "@nexus/errors";
import { prisma } from "../lib/prisma.js";

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export function checkLockout(credential: {
  failedLoginAttempts: number;
  lockedUntil: Date | null;
}): void {
  if (credential.lockedUntil && credential.lockedUntil > new Date()) {
    // Deliberately identical to the invalid-credentials response: revealing
    // "this account is locked" would confirm that the email exists.
    throw new UnauthorizedError("Invalid email or password");
  }
}

export async function handleFailedLogin(credentialId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: credentialId },
      data: {
        failedLoginAttempts: { increment: 1 },
      },
    });

    if (updated.failedLoginAttempts >= MAX_LOGIN_ATTEMPTS) {
      await tx.user.update({
        where: { id: credentialId },
        data: {
          lockedUntil: new Date(Date.now() + LOCK_DURATION_MS),
        },
      });
    }
  });
}

export async function resetLoginAttempts(credentialId: string): Promise<void> {
  await prisma.user.update({
    where: { id: credentialId },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLogin: new Date(),
    },
  });
}
