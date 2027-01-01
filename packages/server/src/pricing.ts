import { CommerceError, fail } from "./errors.js";

export interface Promotion {
  id?: string;
  label?: string;
  type: "percent" | "fixed" | "free_shipping";
  value: number;
  minSubtotal: number;
  maxDiscount: number | null;
  expiresAt: Date | null;
  active: boolean;
  startsAt?: Date | null;
  /** When set, only matching lines are discounted and counted towards the minimum. All given conditions must match. */
  category?: string | null;
  tag?: string | null;
  productIds?: string[] | null;
  /** May be added to other combinable promotions. Everything else stands alone. */
  combinable?: boolean;
}
/** Kept as an alias for code written against v0.1. */
export type Coupon = Promotion;
export interface PriceLine {
  unitPrice: number;
  quantity: number;
  productId?: string;
  category?: string | null;
  /** The category and everything above it. A discount for "Clothing" then also counts for "Shirts" below it. */
  categories?: string[] | null;
  tags?: string[];
  /** Gift cards: never discounted and never taxed. */
  plain?: boolean;
  taxClass?: string;
}
export interface TaxRate {
  name: string;
  rateBps: number;
  taxClass: string;
  appliesToShipping: boolean;
}
export interface TaxLine {
  name: string;
  rateBps: number;
  taxable: number;
  amount: number;
  shipping?: boolean;
}
export interface PriceInput {
  lines: PriceLine[];
  promotions?: Promotion[];
  shipping?: { price: number; freeOver: number | null } | null;
  taxRates?: TaxRate[];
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
export interface Calculation extends Totals {
  /** Same order as the input lines. The shares add up exactly to discount and to the tax on goods. */
  lines: { discount: number; tax: number }[];
  discounts: { id?: string; label: string; amount: number; freeShipping?: boolean }[];
  taxLines: TaxLine[];
}

/** Splits an amount by weight without losing or inventing a unit: floors first, then hands the rest to the largest fractions. */
export function allocate(amount: number, weights: number[]): number[] {
  const total = weights.reduce((n, w) => n + w, 0);
  if (total === 0) return weights.map(() => 0);
  // BigInt because amount * weight can pass the range in which numbers are exact.
  const parts = weights.map((w, i) => {
    const product = BigInt(amount) * BigInt(w);
    return { i, floor: Number(product / BigInt(total)), rest: product % BigInt(total) };
  });
  let left = amount - parts.reduce((n, p) => n + p.floor, 0);
  const result = parts.map((p) => p.floor);
  for (const p of [...parts].sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1))) {
    if (left-- <= 0) break;
    result[p.i]! += 1;
  }
  return result;
}

const matches = (p: Promotion, l: PriceLine) =>
  !l.plain &&
  (!p.category || l.category === p.category || !!l.categories?.includes(p.category)) &&
  (!p.tag || !!l.tags?.includes(p.tag)) &&
  (!p.productIds?.length || p.productIds.includes(l.productId ?? ""));
const ORDER = { percent: 0, fixed: 1, free_shipping: 2 } as const;
const taxOf = (taxable: number, bps: number, inclusive: boolean) => Math.round((taxable * bps) / (inclusive ? 10000 + bps : 10000));

/**
 * The one price calculation, used for quotes, checkouts and tests. Integers only, and the same input always gives the same result.
 * Order: goods, then percentage discounts, then fixed discounts, then shipping, then tax on what is left. Tax is rounded once per rate.
 */
export function calculate(input: PriceInput): Calculation {
  const now = input.now ?? new Date();
  const gross = input.lines.map((l) => l.unitPrice * l.quantity);
  const subtotal = gross.reduce((n, g) => n + g, 0);
  const given = gross.map(() => 0);
  const discounts: Calculation["discounts"] = [];
  let freeShipping = false;

  for (const p of [...(input.promotions ?? [])].sort((a, b) => ORDER[a.type] - ORDER[b.type])) {
    if (!p.active || (p.startsAt && p.startsAt > now) || (p.expiresAt && p.expiresAt <= now))
      fail("INVALID_COUPON", "Coupon is not active");
    const on = input.lines.map((l) => matches(p, l));
    const eligible = gross.reduce((n, g, i) => n + (on[i] ? g : 0), 0);
    if (eligible === 0 && subtotal > 0) fail("INVALID_COUPON", "Coupon does not apply to anything in this cart");
    if (eligible < p.minSubtotal) fail("INVALID_COUPON", "Cart is below the coupon minimum", { minSubtotal: p.minSubtotal });
    // Combined promotions work on what the earlier ones left over, so together they can never exceed the price.
    const open = gross.map((g, i) => (on[i] ? g - given[i]! : 0));
    const rest = open.reduce((n, v) => n + v, 0);
    let amount = p.type === "percent" ? Math.round((rest * p.value) / 100) : p.type === "fixed" ? p.value : 0;
    if (p.maxDiscount !== null) amount = Math.min(amount, p.maxDiscount);
    amount = Math.min(amount, rest);
    allocate(amount, open).forEach((share, i) => {
      given[i]! += share;
    });
    if (p.type === "free_shipping") freeShipping = true;
    discounts.push({ id: p.id, label: p.label ?? "Discount", amount, ...(p.type === "free_shipping" && { freeShipping: true }) });
  }
  const discount = given.reduce((n, d) => n + d, 0);
  const net = gross.map((g, i) => g - given[i]!);

  const s = input.shipping;
  const shipping = !s || freeShipping || (s.freeOver !== null && subtotal - discount >= s.freeOver) ? 0 : s.price;

  const inclusive = input.taxInclusive ?? false;
  const lineTax = gross.map(() => 0);
  const taxLines: TaxLine[] = [];
  for (const rate of input.taxRates ?? []) {
    if (rate.rateBps === 0) continue;
    const taxed = input.lines.map((l, i) => (!l.plain && (l.taxClass ?? "standard") === rate.taxClass ? net[i]! : 0));
    const taxable = taxed.reduce((n, v) => n + v, 0);
    if (taxable > 0) {
      const amount = taxOf(taxable, rate.rateBps, inclusive);
      allocate(amount, taxed).forEach((share, i) => {
        lineTax[i]! += share;
      });
      taxLines.push({ name: rate.name, rateBps: rate.rateBps, taxable, amount });
    }
    if (rate.appliesToShipping && shipping > 0)
      taxLines.push({
        name: rate.name,
        rateBps: rate.rateBps,
        taxable: shipping,
        amount: taxOf(shipping, rate.rateBps, inclusive),
        shipping: true,
      });
  }
  const tax = taxLines.reduce((n, t) => n + t.amount, 0);
  const total = subtotal - discount + shipping + (inclusive ? 0 : tax);
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(subtotal)) fail("VALIDATION_ERROR", "Amount is too large");
  return { subtotal, discount, shipping, tax, total, lines: given.map((d, i) => ({ discount: d, tax: lineTax[i]! })), discounts, taxLines };
}

/**
 * Chooses the promotions that give the customer the lowest total. Either one promotion on its own, or all combinable ones together.
 * An entered coupon must be valid by itself (otherwise this throws) and wins ties.
 */
export function bestPromotions(
  input: Omit<PriceInput, "promotions">,
  coupon: Promotion | null,
  automatic: Promotion[],
): { promotions: Promotion[]; result: Calculation } {
  const price = (promotions: Promotion[]) => ({ promotions, result: calculate({ ...input, promotions }) });
  let best = price(coupon ? [coupon] : []);
  const valid: Promotion[] = coupon ? [coupon] : [];
  for (const p of automatic) {
    try {
      const candidate = price([p]);
      valid.push(p);
      if (candidate.result.total < best.result.total) best = candidate;
    } catch (e) {
      if (!(e instanceof CommerceError && e.code === "INVALID_COUPON")) throw e;
    }
  }
  const together = valid.filter((p) => p.combinable);
  if (together.length > 1) {
    const candidate = price(together);
    if (candidate.result.total < best.result.total) best = candidate;
  }
  return best;
}

/** What returning some units of a line is worth, given how many were returned before. Returning all of them always adds up to the full price paid. */
export function returnValue(
  line: { unitPrice: number; quantity: number; discount: number; tax: number },
  alreadyReturned: number,
  returning: number,
  taxInclusive: boolean,
): number {
  const paid = line.unitPrice * line.quantity - line.discount + (taxInclusive ? 0 : line.tax);
  const upTo = (units: number) => Number((BigInt(paid) * BigInt(units)) / BigInt(line.quantity));
  return upTo(alreadyReturned + returning) - upTo(alreadyReturned);
}

/** Short form for one coupon and one tax rate. */
export function computeTotals(input: {
  lines: PriceLine[];
  coupon?: Promotion | null;
  shipping?: PriceInput["shipping"];
  taxBps?: number;
  taxInclusive?: boolean;
  now?: Date;
}): Totals {
  const { subtotal, discount, shipping, tax, total } = calculate({
    lines: input.lines,
    promotions: input.coupon ? [input.coupon] : [],
    shipping: input.shipping,
    taxInclusive: input.taxInclusive,
    now: input.now,
    taxRates: input.taxBps ? [{ name: "Tax", rateBps: input.taxBps, taxClass: "standard", appliesToShipping: false }] : [],
  });
  return { subtotal, discount, shipping, tax, total };
}
