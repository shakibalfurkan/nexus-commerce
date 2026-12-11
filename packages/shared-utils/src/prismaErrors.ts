/**
 * Detect a Prisma unique-constraint violation (P2002) without relying solely
 * on `instanceof` — the generated client's error class is per-service, and
 * duplicate-key races also surface through wrapped errors.
 */
export function isPrismaUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
