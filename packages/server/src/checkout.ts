import type pg from "pg";
import { z } from "zod";
import { cartLines, requireCart } from "./cart.js";
import { many, newId, newToken, one, sha256, tx, type Pool, type Q } from "./db.js";
import { fail } from "./errors.js";
import { computeTotals, type Coupon } from "./pricing.js";
import { assertTransition, checkoutTransitions } from "./states.js";

export const address = z.object({
  name: z.string().min(1).max(200), line1: z.string().min(1).max(200), line2: z.string().max(200).optional(),
  city: z.string().min(1).max(100), region: z.string().max(100).optional(), postalCode: z.string().min(1).max(20),
  country: z.string().regex(/^[A-Z]{2}$/),
}).strict();
export const checkoutInput = z.object({
  cartId: z.string(), email: z.email(), shippingAddress: address, billingAddress: address.optional(),
  shippingMethodId: z.string(), couponCode: z.string().max(64).optional(),
}).strict();

export interface Line { variantId: string; sku: string; title: string; unitPrice: number; quantity: number }

export async function getCheckout(q: Q, storeId: string, id: string, token: string) {
  const row = await one(q, `SELECT id, status, email, lines, currency, subtotal, discount, shipping, tax, total,
    expires_at AS "expiresAt" FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3`, [storeId, id, sha256(token)]);
  if (!row) fail("CHECKOUT_NOT_FOUND", "Checkout not found");
  const order = await one(q, `SELECT id, number FROM orders WHERE store_id=$1 AND checkout_id=$2`, [storeId, id]);
  return { ...row, order: order ?? null };
}

/** Reserve stock atomically. Variant rows are updated in id order to avoid deadlocks. */
export async function reserve(c: pg.PoolClient, storeId: string, lines: Line[]): Promise<void> {
  for (const l of [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
    const res = await c.query("UPDATE variants SET reserved=reserved+$3 WHERE store_id=$1 AND id=$2 AND on_hand-reserved >= $3", [storeId, l.variantId, l.quantity]);
    if (!res.rowCount) fail("INSUFFICIENT_STOCK", "Not enough stock", { variantId: l.variantId });
  }
}

/** Move an open checkout to expired/cancelled and give its stock back. Caller must hold the row lock. */
export async function release(c: pg.PoolClient, checkout: { id: string; store_id: string; status: string; lines: Line[] }, to: "expired" | "cancelled") {
  assertTransition(checkoutTransitions, checkout.status, to);
  for (const l of [...checkout.lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
    await c.query("UPDATE variants SET reserved=reserved-$3 WHERE store_id=$1 AND id=$2", [checkout.store_id, l.variantId, l.quantity]);
  }
  await c.query("UPDATE checkouts SET status=$2 WHERE id=$1", [checkout.id, to]);
}

export async function createCheckout(pool: Pool, storeId: string, cartToken: string, customerId: string | null, input: z.infer<typeof checkoutInput>) {
  const token = newToken();
  const id = newId("chk");
  await tx(pool, async (c) => {
    const cart = await requireCart(c, storeId, input.cartId, cartToken, true);
    if (cart.customer_id && cart.customer_id !== customerId) fail("FORBIDDEN", "Cart belongs to another customer");
    if (await one(c, "SELECT 1 FROM checkouts WHERE cart_id=$1 AND status IN ('pending','awaiting_payment')", [cart.id]))
      fail("CONFLICT", "This cart already has an open checkout; cancel it first");
    const lines = await cartLines(c, storeId, cart.id);
    if (!lines.length) fail("CART_EMPTY", "Cart is empty");
    if (lines.some((l) => l.status !== "active")) fail("INVALID_PRODUCT_VARIANT", "A product in the cart is no longer available");

    const country = input.shippingAddress.country;
    const store = await one(c, "SELECT currency, tax_inclusive FROM stores WHERE id=$1", [storeId]);
    const method = await one(c, `SELECT price, free_over AS "freeOver" FROM shipping_methods WHERE store_id=$1 AND id=$2 AND country IN ($3,'*')`,
      [storeId, input.shippingMethodId, country]);
    if (!method) fail("VALIDATION_ERROR", "Shipping method is not available for this address");
    const tax = await one(c, "SELECT rate_bps FROM tax_rates WHERE store_id=$1 AND country=$2", [storeId, country]);

    let coupon: (Coupon & { id: string; usageLimit: number | null }) | undefined;
    if (input.couponCode) {
      // Row lock serialises concurrent checkouts so a usage limit cannot be exceeded.
      coupon = await one(c, `SELECT id, type, value, min_subtotal AS "minSubtotal", max_discount AS "maxDiscount",
        usage_limit AS "usageLimit", expires_at AS "expiresAt", active FROM coupons WHERE store_id=$1 AND code=$2 FOR UPDATE`,
        [storeId, input.couponCode.toUpperCase()]);
      if (!coupon) fail("INVALID_COUPON", "Coupon not found");
      if (coupon.usageLimit !== null) {
        const used = await one(c, "SELECT count(*)::int AS n FROM checkouts WHERE coupon_id=$1 AND status IN ('pending','awaiting_payment','completed')", [coupon.id]);
        if (used.n >= coupon.usageLimit) fail("INVALID_COUPON", "Coupon usage limit reached");
      }
    }
    const t = computeTotals({ lines, coupon, shipping: method, taxBps: tax?.rate_bps ?? 0, taxInclusive: store.tax_inclusive });
    if (t.total <= 0) fail("VALIDATION_ERROR", "Zero-total checkouts are not supported yet");
    const snapshot: Line[] = lines.map(({ variantId, sku, title, unitPrice, quantity }) => ({ variantId, sku, title, unitPrice, quantity }));
    await reserve(c, storeId, snapshot);
    await c.query(`INSERT INTO checkouts (id,store_id,cart_id,token_hash,customer_id,email,shipping_address,billing_address,lines,currency,
      subtotal,discount,shipping,tax,total,coupon_id,status,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'pending', now() + interval '30 minutes')`,
      [id, storeId, cart.id, sha256(token), customerId, input.email.toLowerCase(), input.shippingAddress,
        input.billingAddress ?? input.shippingAddress, JSON.stringify(snapshot), store.currency,
        t.subtotal, t.discount, t.shipping, t.tax, t.total, coupon?.id ?? null]);
  });
  return { token, checkout: await getCheckout(pool, storeId, id, token) };
}

export async function shippingOptions(q: Q, storeId: string, country: string) {
  return many(q, `SELECT id, name, price, free_over AS "freeOver" FROM shipping_methods WHERE store_id=$1 AND country IN ($2,'*') ORDER BY price`, [storeId, country]);
}
