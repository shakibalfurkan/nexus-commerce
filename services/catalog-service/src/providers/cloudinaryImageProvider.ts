import { v2 as cloudinary } from "cloudinary";
import config, { cloudinaryConfigured } from "../config/index.js";
import logger from "../utils/logger.js";
import { ImageProviderError } from "./imageProviderError.js";
import type { ImageProvider } from "./imageProviderInterface.js";

/**
 * Cloudinary adapter. The only file that imports the vendor SDK.
 * Unconfigured (env absent) → every upload fails with a typed
 * ImageProviderError; destroy() degrades to a logged no-op.
 */
if (cloudinaryConfigured) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloud_name!,
    api_key: config.cloudinary.api_key!,
    api_secret: config.cloudinary.api_secret!,
    secure: true,
  });
}

export const isImageStorageConfigured = cloudinaryConfigured;

export const imageProvider: ImageProvider = {
  async upload(localPath, folder) {
    if (!cloudinaryConfigured) {
      throw new ImageProviderError("Image storage is not configured", false);
    }
    try {
      const result = await cloudinary.uploader.upload(localPath, {
        folder,
        resource_type: "image",
      });
      return { url: result.secure_url, publicId: result.public_id };
    } catch (error) {
      throw new ImageProviderError(
        error instanceof Error ? error.message : "Cloudinary upload failed",
      );
    }
  },

  async destroy(publicId) {
    if (!cloudinaryConfigured) return;
    try {
      await cloudinary.uploader.destroy(publicId);
    } catch (error) {
      // Best-effort cleanup: a leaked asset is logged, never fatal.
      logger.error("[ImageProvider] Cloudinary destroy failed", {
        publicId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
};
