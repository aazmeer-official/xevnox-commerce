import type pg from "pg";
import { z } from "zod";
import { type CartAccess, type CartLine, cartLines, priceLines, requireCart, shippingRequest } from "./cart.js";
import { newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { fail } from "./errors.js";
import type { PluginHost } from "./plugins.js";
import type { Shipping, ShippingOption } from "./shipping.js";
import { assertTransition, checkoutTransitions } from "./states.js";

export const address = z
  .object({
    name: z.string().min(1).max(200),
    line1: z.string().min(1).max(200),
    line2: z.string().max(200).optional(),
    city: z.string().min(1).max(100),
    region: z.string().max(100).optional(),
    postalCode: z.string().min(1).max(20),
    country: z.string().regex(/^[A-Z]{2}$/),
    phone: z.string().max(40).optional(),
  })
  .strict();
export type Address = z.infer<typeof address>;
export const checkoutInput = z
  .object({
    cartId: z.string(),
    email: z.email(),
    shippingAddress: address,
    billingAddress: address.optional(),
    shippingMethodId: z.string(),
    couponCode: z.string().max(64).optional(),
    /** Optional safety check: the total the customer was shown. Checkout is refused if the real total differs. */
    expectedTotal: z.number().int().min(0).optional(),
  })
  .strict();

export interface Line {
  variantId: string;
  sku: string;
  title: string;
  unitPrice: number;
  quantity: number;
}

export async function getCheckout(q: Q, storeId: string, id: string, token: string) {
  const row = await one(
    q,
    `SELECT id, status, email, lines, currency, subtotal, discount, shipping, tax, total, discount_label AS "discountLabel",
    shipping_label AS "shippingLabel", shipping_address AS "shippingAddress", expires_at AS "expiresAt" FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3`,
    [storeId, id, sha256(token)],
  );
  if (!row) fail("CHECKOUT_NOT_FOUND", "Checkout not found");
  const order = await one(q, `SELECT id, number FROM orders WHERE store_id=$1 AND checkout_id=$2`, [storeId, id]);
  return { ...row, order: order ?? null };
}

/** Reserve stock atomically. Variant rows are updated in id order to avoid deadlocks. */
export async function reserve(c: pg.PoolClient, storeId: string, lines: Line[]): Promise<void> {
  for (const l of [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
    const res = await c.query("UPDATE variants SET reserved=reserved+$3 WHERE store_id=$1 AND id=$2 AND on_hand-reserved >= $3", [
      storeId,
      l.variantId,
      l.quantity,
    ]);
    if (!res.rowCount) fail("INSUFFICIENT_STOCK", `Not enough stock for ${l.title}`, { variantId: l.variantId });
  }
}

/** Move an open checkout to expired/cancelled and give its stock back. Caller must hold the row lock. */
export async function release(
  c: pg.PoolClient,
  checkout: { id: string; store_id: string; status: string; lines: Line[] },
  to: "expired" | "cancelled",
) {
  assertTransition(checkoutTransitions, checkout.status, to);
  for (const l of [...checkout.lines].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
    await c.query("UPDATE variants SET reserved=reserved-$3 WHERE store_id=$1 AND id=$2", [checkout.store_id, l.variantId, l.quantity]);
  }
  await c.query("UPDATE checkouts SET status=$2 WHERE id=$1", [checkout.id, to]);
}

const snapshot = (lines: CartLine[]): Line[] =>
  lines.map(({ variantId, sku, title, variantTitle, unitPrice, quantity }) => ({
    variantId,
    sku,
    title: variantTitle === "Default" ? title : `${title} - ${variantTitle}`,
    unitPrice,
    quantity,
  }));
const fingerprint = (lines: CartLine[]) => JSON.stringify(lines.map((l) => [l.variantId, l.quantity, l.unitPrice, l.weightGrams]));

export interface CheckoutServices {
  shipping: Shipping;
  plugins: PluginHost;
}
export async function createCheckout(
  pool: Pool,
  services: CheckoutServices,
  storeId: string,
  access: CartAccess,
  input: z.infer<typeof checkoutInput>,
) {
  const token = newToken();
  const id = newId("chk");
  const email = input.email.toLowerCase();

  // External calls (shipping quotes, plugin rules) happen before the transaction so they never hold row locks.
  await requireCart(pool, storeId, input.cartId, access);
  const seen = await cartLines(pool, storeId, input.cartId);
  if (!seen.length) fail("CART_EMPTY", "Cart is empty");
  const { currency } = await one(pool, "SELECT currency FROM stores WHERE id=$1", [storeId]);
  let rate: ShippingOption | null = null;
  if (services.shipping.isProviderRate(input.shippingMethodId))
    rate = await services.shipping.providerRate(input.shippingMethodId, shippingRequest(seen, currency, input.shippingAddress));
  await services.plugins.validateCheckout({
    storeId,
    customerId: access.customerId,
    email,
    shippingAddress: input.shippingAddress,
    currency,
    subtotal: seen.reduce((n, l) => n + l.unitPrice * l.quantity, 0),
    lines: snapshot(seen),
  });

  await tx(pool, async (c) => {
    const cart = await requireCart(c, storeId, input.cartId, access, true);
    if (cart.customer_id && cart.customer_id !== access.customerId) fail("FORBIDDEN", "Cart belongs to another customer");
    if (await one(c, "SELECT 1 FROM checkouts WHERE cart_id=$1 AND status IN ('pending','awaiting_payment')", [cart.id]))
      fail("CONFLICT", "This cart already has an open checkout; cancel it first");
    const lines = await cartLines(c, storeId, cart.id);
    if (fingerprint(lines) !== fingerprint(seen))
      fail("PRICE_CHANGED", "The cart changed while checking out, please review it and try again");
    if (lines.some((l) => l.status !== "active")) fail("INVALID_PRODUCT_VARIANT", "A product in the cart is no longer available");

    const p = await priceLines(c, storeId, lines, {
      couponCode: input.couponCode,
      country: input.shippingAddress.country,
      shipping: rate,
      shippingMethodId: input.shippingMethodId,
      email,
      forCheckout: true,
    });
    const t = p.totals;
    if (input.expectedTotal !== undefined && input.expectedTotal !== t.total)
      fail("PRICE_CHANGED", "The total has changed, please review your order", { total: t.total });
    const items = snapshot(lines);
    await reserve(c, storeId, items);
    await c.query(
      `INSERT INTO checkouts (id,store_id,cart_id,token_hash,customer_id,email,shipping_address,billing_address,lines,currency,
      subtotal,discount,shipping,tax,total,coupon_id,discount_label,shipping_label,status,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'pending', now() + interval '30 minutes')`,
      [
        id,
        storeId,
        cart.id,
        sha256(token),
        access.customerId,
        email,
        input.shippingAddress,
        input.billingAddress ?? input.shippingAddress,
        JSON.stringify(items),
        p.currency,
        t.subtotal,
        t.discount,
        t.shipping,
        t.tax,
        t.total,
        p.promotion?.id ?? null,
        p.promotion?.label ?? null,
        p.shipping?.name ?? null,
      ],
    );
  });
  return { token, checkout: await getCheckout(pool, storeId, id, token) };
}
