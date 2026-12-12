/**
 * Slug helpers (decision D7): slugs are globally unique and immutable.
 * Reserved words can never be a shop slug whose path could shadow a surface.
 */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const RESERVED_SLUGS = new Set([
  "admin",
  "admins",
  "api",
  "customers",
  "health",
  "internal",
  "me",
  "sellers",
  "shops",
  "products",
  "categories",
  "reviews",
]);

export function slugify(input: string): string {
  const slug = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || "item";
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

/** First free candidate: base, base-2, base-3, … (caller checks existence). */
export function slugCandidate(base: string, attempt: number): string {
  return attempt <= 1 ? base : `${base}-${attempt}`;
}
