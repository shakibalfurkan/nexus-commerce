/** Typed image-provider failure so callers branch on cause (unconfigured vs upstream). */
export class ImageProviderError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable = true) {
    super(message);
    this.name = "ImageProviderError";
    this.retryable = retryable;
  }
}
