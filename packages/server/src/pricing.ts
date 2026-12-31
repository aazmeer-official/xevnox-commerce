import { CommerceError, fail } from "./errors.js";

export interface Promotion {
  type: "percent" | "fixed" | "free_shipping";
  value: number;
  minSubtotal: number;
  maxDiscount: number | null;
  expiresAt: Date | null;
  active: boolean;
  startsAt?: Date | null;
  /** When set, only matching lines are discounted and counted towards the minimum. */
  category?: string | null;
  tag?: string | null;
}
/** Kept as an alias for code written against v0.1. */
export type Coupon = Promotion;
export interface PriceLine {
  unitPrice: number;
  quantity: number;
  category?: string | null;
  tags?: string[];
}
export interface PriceInput {
  lines: PriceLine[];
  coupon?: Promotion | null;
  shipping?: { price: number; freeOver: number | null } | null;
  taxBps?: number;
  taxInclusive?: boolean;
  now?: Date;
}
export interface Totals {
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
}

const sum = (lines: PriceLine[]) => lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0);

/** Deterministic, integer-only price calculation. Rounds half up once per figure. */
export function computeTotals(input: PriceInput): Totals {
  const subtotal = sum(input.lines);
  const c = input.coupon;
  let discount = 0;
  if (c) {
    const now = input.now ?? new Date();
    if (!c.active || (c.startsAt && c.startsAt > now) || (c.expiresAt && c.expiresAt <= now))
      fail("INVALID_COUPON", "Coupon is not active");
    const eligible = sum(input.lines.filter((l) => (!c.category || l.category === c.category) && (!c.tag || l.tags?.includes(c.tag))));
    if ((c.category || c.tag) && eligible === 0) fail("INVALID_COUPON", "Coupon does not apply to anything in this cart");
    if (eligible < c.minSubtotal) fail("INVALID_COUPON", "Cart is below the coupon minimum", { minSubtotal: c.minSubtotal });
    if (c.type === "percent") discount = Math.round((eligible * c.value) / 100);
    if (c.type === "fixed") discount = c.value;
    if (c.maxDiscount !== null) discount = Math.min(discount, c.maxDiscount);
    discount = Math.min(discount, eligible);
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

/**
 * Discounts never stack: the customer gets whichever single promotion gives the lowest total.
 * An entered coupon must be valid on its own (otherwise this throws) and wins ties.
 */
export function bestPromotion<P extends Promotion>(
  input: Omit<PriceInput, "coupon">,
  coupon: P | null,
  automatic: P[],
): { promotion: P | null; totals: Totals } {
  let best: { promotion: P | null; totals: Totals } = { promotion: coupon, totals: computeTotals({ ...input, coupon }) };
  for (const promotion of automatic) {
    try {
      const totals = computeTotals({ ...input, coupon: promotion });
      if (totals.total < best.totals.total) best = { promotion, totals };
    } catch (e) {
      if (!(e instanceof CommerceError && e.code === "INVALID_COUPON")) throw e;
    }
  }
  return best;
}
