import type { ClientSession } from "mongoose";

/** A Mongo transaction session; required on every write-path repository call. */
export type MongoSession = ClientSession;

export interface CursorPaginationParams {
  cursor?: string;
  limit: number;
}

export interface CursorPaginationResult<T> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}
