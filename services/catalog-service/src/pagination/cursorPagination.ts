import type {
  CursorPaginationParams,
  CursorPaginationResult,
} from "../types/database.types.js";

/**
 * Generic `{v, id}` cursor: `v` is the sort-key value of the last row
 * (ISO date string for newest, number for price/rating/score), `id` the
 * `_id` string that breaks ties. Callers build the Mongo/Mongoose filter
 * per sort (see product repository) — this module only encodes/decodes and
 * slices limit+1 results, mirroring identity's cursor pagination shape.
 */
const CURSOR_ENCODING = "base64url" as const;

export interface DecodedCursor {
  v: string | number;
  id: string;
}

export function encodeCursor(v: string | number, id: string): string {
  return Buffer.from(JSON.stringify({ v, id })).toString(CURSOR_ENCODING);
}

export function decodeCursor(cursor: string): DecodedCursor {
  try {
    const decoded = Buffer.from(cursor, CURSOR_ENCODING).toString("utf-8");
    const parsed = JSON.parse(decoded) as { v?: unknown; id?: unknown };
    if (
      (typeof parsed.v !== "string" && typeof parsed.v !== "number") ||
      typeof parsed.id !== "string" ||
      !parsed.id
    ) {
      throw new Error("Invalid cursor payload");
    }
    return { v: parsed.v, id: parsed.id };
  } catch {
    throw new Error(
      "Invalid cursor format. Cursor must be a valid base64url-encoded JSON object with 'v' and 'id' fields.",
    );
  }
}

export function paginateResult<T>(
  results: T[],
  limit: number,
  getSortValue: (item: T) => string | number,
  getId: (item: T) => string,
): CursorPaginationResult<T> {
  const hasMore = results.length > limit;
  const data = hasMore ? results.slice(0, limit) : results;
  const last = data[data.length - 1];
  const nextCursor = last ? encodeCursor(getSortValue(last), getId(last)) : null;
  return { data, nextCursor, hasMore };
}

/** Clamps limit to 1..50 (catalog max page size per TODO.md). */
export function parsePaginationParams(
  params: CursorPaginationParams,
): Required<CursorPaginationParams> {
  return {
    cursor: params.cursor ?? "",
    limit: Math.min(Math.max(params.limit || 20, 1), 50),
  };
}
