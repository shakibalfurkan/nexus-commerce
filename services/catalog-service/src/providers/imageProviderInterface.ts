/**
 * Image hosting boundary (adapter pattern, mirroring notification-service's
 * email provider): domain code depends on this interface only; the
 * Cloudinary SDK lives exclusively in cloudinaryImageProvider.ts.
 */
export interface UploadedImage {
  url: string;
  publicId: string;
}

export interface ImageProvider {
  /** Uploads a local temp file (multer-staged) to `folder`. */
  upload(localPath: string, folder: string): Promise<UploadedImage>;
  /** Best-effort asset removal; implementations log, never throw caller-fatal errors. */
  destroy(publicId: string): Promise<void>;
}
