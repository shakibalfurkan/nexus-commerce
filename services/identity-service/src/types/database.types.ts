import { prisma } from "../lib/prisma.js";

export type PrismaTransaction =
  | Parameters<Parameters<typeof prisma.$transaction>[0]>[0]
  | typeof prisma;

export interface CursorPaginationParams {
  cursor?: string;
  limit: number;
}

export interface CursorPaginationResult<T> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}
