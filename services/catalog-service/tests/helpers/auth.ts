import jwt from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";

/** Mints identity-shaped access tokens with the vitest-config test secret. */
export function mintToken(role: "SELLER" | "CUSTOMER" | "ADMIN" | "SUPER_ADMIN", userId = uuidv4()): string {
  return jwt.sign(
    {
      id: userId,
      email: `${userId}@test.local`,
      role: [role],
      activeRole: role,
      tokenType: "access",
    },
    "test-access-secret",
    {
      algorithm: "HS256",
      issuer: "nexus-identity",
      audience: "nexus-clients",
      expiresIn: "15m",
    },
  );
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
