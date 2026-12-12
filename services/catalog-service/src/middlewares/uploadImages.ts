import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import type { NextFunction, Request, Response } from "express";
import { BadRequestError } from "@nexus/errors";
import logger from "../utils/logger.js";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

/**
 * Temp staging root: `<service-root>/uploads/` (gitignored). Valid from
 * both src/ (tsx dev) and dist/ (built) because both sit one level below
 * the service root. Files live ONLY between the multer save and the
 * Cloudinary upload in the same request — service code deletes them in a
 * finally block, and sweepStaleUploads() runs once at startup.
 */
export const uploadsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "uploads",
);

fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = MIME_TO_EXT[file.mimetype] ?? ".img";
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`);
  },
});

function fileFilter(
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
): void {
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(new BadRequestError("Only JPEG, PNG and WebP images are allowed", "file"));
    return;
  }
  cb(null, true);
}

/** Deletes staged temp files (called by services in finally, and on multer errors). */
export function cleanupTempFiles(files: Express.Multer.File[] | undefined): void {
  if (!files) return;
  for (const file of files) {
    fs.unlink(file.path, (err) => {
      if (err && (err as NodeJS.ErrnoException).code !== "ENOENT") {
        logger.error("[Upload] Temp file cleanup failed", { path: file.path });
      }
    });
  }
}

/** One-shot startup sweep: removes staged files orphaned by a crash (>1h old). */
export function sweepStaleUploads(maxAgeMs = 60 * 60 * 1000): void {
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(uploadsDir)) {
      const fullPath = path.join(uploadsDir, name);
      try {
        if (now - fs.statSync(fullPath).mtimeMs > maxAgeMs) {
          fs.unlinkSync(fullPath);
          logger.warn("[Upload] Swept stale temp upload", { file: name });
        }
      } catch {
        // Race with cleanup — ignore.
      }
    }
  } catch (err) {
    logger.warn("[Upload] Stale-upload sweep failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Multer middleware factory: stages up to `maxFiles` images to disk, then
 * downstream service code uploads them to Cloudinary and deletes the temps.
 * On any multer error the already-staged files are removed before failing.
 */
export function uploadImages(fieldName: string, maxFiles: number) {
  const handler = multer({
    storage,
    limits: { fileSize: MAX_FILE_SIZE_BYTES, files: maxFiles },
    fileFilter,
  }).array(fieldName, maxFiles);

  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res, (err) => {
      if (err) {
        cleanupTempFiles(req.files as Express.Multer.File[] | undefined);
        next(err);
        return;
      }
      next();
    });
  };
}

export function stagedFiles(req: Request): Express.Multer.File[] {
  return (req.files as Express.Multer.File[] | undefined) ?? [];
}
