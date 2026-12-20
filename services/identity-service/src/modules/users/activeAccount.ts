import { UnauthorizedError } from "@nexus/errors";
import * as UserRepository from "../../repositories/user.js";
import type { UserResponseDTO } from "./user.dto.js";

/**
 * Fresh account-state gate for self-service operations that mutate the
 * caller's own account. Access tokens carry no account state, and a suspension
 * or deletion can happen while an access token is still live, so these paths
 * re-read the user row instead of trusting JWT role claims alone.
 */
export async function requireActiveAccount(
  userId: string,
): Promise<UserResponseDTO> {
  const user = await UserRepository.findUserByIdIncludingDeleted(userId);

  if (!user || user.deletedAt) {
    throw new UnauthorizedError("Invalid account");
  }

  if (user.suspendedAt) {
    throw new UnauthorizedError("ACCOUNT_SUSPENDED");
  }

  return user;
}
