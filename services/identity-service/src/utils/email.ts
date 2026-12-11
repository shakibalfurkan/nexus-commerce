/**
 * Canonical email form. The database enforces lowercase emails, so every
 * storage/lookup path normalizes through this one helper.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
