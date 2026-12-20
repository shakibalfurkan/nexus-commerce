/** Typed failure from a payment provider call or webhook verification. */
export class PaymentProviderError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { code: string; retryable?: boolean; cause?: unknown },
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : {});
    this.name = "PaymentProviderError";
    this.code = options.code;
    this.retryable = options.retryable ?? false;
  }
}
