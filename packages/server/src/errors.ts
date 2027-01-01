const STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  MFA_REQUIRED: 401,
  FORBIDDEN: 403,
  MFA_SETUP_REQUIRED: 403,
  REAUTH_REQUIRED: 403,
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
  GIFT_CARD_INVALID: 400,
  GIFT_CARD_EXPIRED: 400,
  GIFT_CARD_EMPTY: 400,
  PAYMENT_FAILED: 402,
  REFUND_FAILED: 402,
  ORDER_NOT_FOUND: 404,
  RETURN_NOT_ALLOWED: 409,
  INVALID_STATE_TRANSITION: 409,
  CONFLICT: 409,
  PLAN_LIMIT: 402,
  RATE_LIMITED: 429,
  STORE_SUSPENDED: 403,
  PLUGIN_ERROR: 502,
  UNAVAILABLE: 503,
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
export const isCode = (e: unknown, ...codes: ErrorCode[]): e is CommerceError => e instanceof CommerceError && codes.includes(e.code);
/**
 * What went wrong, in words, and never empty. Node reports a host with several addresses that all refuse as an AggregateError
 * without a message, so the reasons are inside.
 */
export function reasonOf(e: unknown): string {
  const error = e as { message?: string; errors?: unknown[]; cause?: unknown; code?: string; name?: string } | null | undefined;
  return (
    error?.message ||
    error?.errors?.map(reasonOf).join("; ") ||
    (error?.cause ? reasonOf(error.cause) : "") ||
    error?.code ||
    error?.name ||
    String(e || "Unknown error")
  );
}
