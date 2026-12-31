const STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  PRODUCT_NOT_FOUND: 404,
  INVALID_PRODUCT_VARIANT: 400,
  CART_NOT_FOUND: 404,
  CART_EMPTY: 400,
  INSUFFICIENT_STOCK: 409,
  INVALID_COUPON: 400,
  CHECKOUT_NOT_FOUND: 404,
  CHECKOUT_EXPIRED: 410,
  CHECKOUT_REJECTED: 422,
  PRICE_CHANGED: 409,
  SHIPPING_UNAVAILABLE: 400,
  PAYMENT_FAILED: 402,
  REFUND_FAILED: 402,
  ORDER_NOT_FOUND: 404,
  INVALID_STATE_TRANSITION: 409,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PLUGIN_ERROR: 502,
  INTERNAL_ERROR: 500,
} as const;
export type ErrorCode = keyof typeof STATUS;
export class CommerceError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "CommerceError";
    this.status = STATUS[code];
  }
}
export function fail(code: ErrorCode, message: string, details?: unknown): never {
  throw new CommerceError(code, message, details);
}
