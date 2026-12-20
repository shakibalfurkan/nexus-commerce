import { BadRequestError } from "@nexus/errors";
import type {
  CursorPaginationParams,
  CursorPaginationResult,
} from "../types/database.types.js";

/** Generic `{v, id}` cursor: `v` is the ISO sort-key timestamp, `id` breaks ties. */
const CURSOR_ENCODING = "base64url" as const;

export interface DecodedCursor {
  v: string;
  id: string;
}

export function encodeCursor(v: string, id: string): string {
  return Buffer.from(JSON.stringify({ v, id })).toString(CURSOR_ENCODING);
}

export function decodeCursor(cursor: string): DecodedCursor {
  try {
    const decoded = Buffer.from(cursor, CURSOR_ENCODING).toString("utf-8");
    const parsed = JSON.parse(decoded) as { v?: unknown; id?: unknown };
    if (
      typeof parsed.v !== "string" ||
      Number.isNaN(new Date(parsed.v).getTime()) ||
      typeof parsed.id !== "string" ||
      !parsed.id
    ) {
      throw new Error("Invalid cursor payload");
    }
    return { v: parsed.v, id: parsed.id };
  } catch {
    throw new BadRequestError("Invalid cursor", "cursor");
  }
}

export function paginateByCreatedAt<T extends { createdAt: Date }>(
  rows: T[],
  limit: number,
  idOf: (row: T) => string,
): CursorPaginationResult<T> {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const last = data[data.length - 1];
  return {
    data,
    hasMore,
    nextCursor: last
      ? encodeCursor(last.createdAt.toISOString(), idOf(last))
      : null,
  };
}

export type { CursorPaginationParams, CursorPaginationResult };
