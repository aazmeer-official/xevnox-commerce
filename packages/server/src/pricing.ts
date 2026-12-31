import { fail } from "./errors.js";

export interface Coupon {
  type: "percent" | "fixed" | "free_shipping"; value: number; minSubtotal: number;
  maxDiscount: number | null; expiresAt: Date | null; active: boolean;
}
export interface PriceInput {
  lines: { unitPrice: number; quantity: number }[];
  coupon?: Coupon | null;
  shipping?: { price: number; freeOver: number | null } | null;
  taxBps?: number;
  taxInclusive?: boolean;
  now?: Date;
}
export interface Totals { subtotal: number; discount: number; shipping: number; tax: number; total: number }

/** Deterministic, integer-only price calculation. Rounds half up once per figure. */
export function computeTotals(input: PriceInput): Totals {
  const subtotal = input.lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const c = input.coupon;
  let discount = 0;
  if (c) {
    if (!c.active || (c.expiresAt && c.expiresAt <= (input.now ?? new Date()))) fail("INVALID_COUPON", "Coupon is not active");
    if (subtotal < c.minSubtotal) fail("INVALID_COUPON", "Cart is below the coupon minimum", { minSubtotal: c.minSubtotal });
    if (c.type === "percent") discount = Math.round((subtotal * c.value) / 100);
    if (c.type === "fixed") discount = c.value;
    if (c.maxDiscount !== null) discount = Math.min(discount, c.maxDiscount);
    discount = Math.min(discount, subtotal);
  }
  const s = input.shipping;
  let shipping = 0;
  if (s && c?.type !== "free_shipping") shipping = s.freeOver !== null && subtotal - discount >= s.freeOver ? 0 : s.price;
  const base = subtotal - discount;
  const bps = input.taxBps ?? 0;
  const tax = input.taxInclusive ? Math.round((base * bps) / (10000 + bps)) : Math.round((base * bps) / 10000);
  const total = base + shipping + (input.taxInclusive ? 0 : tax);
  if (!Number.isSafeInteger(total)) fail("VALIDATION_ERROR", "Amount is too large");
  return { subtotal, discount, shipping, tax, total };
}
