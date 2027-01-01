import { createHmac } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import {
  type CartAccess,
  type CartLine,
  cartLines,
  outsideQuotes,
  type PricingServices,
  type ProductKind,
  payableByCard,
  priceLines,
  requireCart,
  taxExempt,
} from "./cart.js";
import { many, newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { fail } from "./errors.js";
import { emit } from "./events.js";
import { findCards, hold, MAX_CARDS, release as releaseCards } from "./gift-cards.js";
import { reserve, unreserve } from "./inventory.js";
import type { PluginHost } from "./plugins.js";
import { assertTransition, checkoutTransitions } from "./states.js";

export const address = z
  .object({
    name: z.string().min(1).max(200),
    line1: z.string().min(1).max(200),
    line2: z.string().max(200).optional(),
    city: z.string().min(1).max(100),
    region: z.string().max(100).optional(),
    /** The United Arab Emirates have none, and many people in Pakistan do not know theirs. */
    postalCode: z
      .string()
      .trim()
      .max(20)
      .transform((v) => v || undefined)
      .optional(),
    country: z.string().regex(/^[A-Z]{2}$/),
    phone: z.string().max(40).optional(),
  })
  .strict();
export type Address = z.infer<typeof address>;
type Place = Pick<Address, "country" | "region">;
const placeOf = (d: { country?: string; region?: string }): Place | null =>
  d.country ? { country: d.country, ...(d.region && { region: d.region }) } : null;
const giftCards = z.array(z.string().min(4).max(64)).max(MAX_CARDS);
const metadata = z.record(z.string().min(1).max(40), z.string().max(500)).refine((m) => Object.keys(m).length <= 20, "At most 20 fields");
const contact = {
  email: z.email(),
  /** Needed when something has to be shipped. */
  shippingAddress: address.optional(),
  shippingMethodId: z.string().optional(),
  billingAddress: address.optional(),
  /** Where the customer lives. It decides the tax on files when nothing is shipped and there is no billing address. */
  country: address.shape.country.optional(),
  region: address.shape.region,
  couponCode: z.string().max(64).optional(),
  /** Codes, and the ids of cards the signed-in customer has saved. They pay first; the rest is left for another payment method. */
  giftCards: giftCards.default([]),
  giftCardIds: giftCards.default([]),
  note: z.string().max(1000).optional(),
  metadata: metadata.default({}),
  /** Optional safety check: the total the customer was shown. Checkout is refused if the real total differs. */
  expectedTotal: z.number().int().min(0).optional(),
};
export const checkoutInput = z.object({ cartId: z.string(), ...contact }).strict();
/** null removes a value. Everything left out stays as it is. */
export const checkoutPatch = z
  .object({
    ...contact,
    shippingAddress: address.nullable(),
    shippingMethodId: z.string().nullable(),
    billingAddress: address.nullable(),
    couponCode: z.string().max(64).nullable(),
    note: z.string().max(1000).nullable(),
    giftCards,
    giftCardIds: giftCards,
    metadata,
  })
  .partial()
  .strict();

export interface Line {
  variantId: string;
  sku: string;
  title: string;
  unitPrice: number;
  quantity: number;
  /** Missing on checkouts from before v0.2, which only knew physical goods. */
  productId?: string;
  kind?: ProductKind;
  discount?: number;
  tax?: number;
  metadata?: Record<string, string>;
}
export const physical = (lines: Line[]) => lines.filter((l) => (l.kind ?? "physical") === "physical");

/** What is left to pay after everything that is already set aside or received. */
export async function amountDue(q: Q, checkout: { id: string; total: number }): Promise<number> {
  const { n } = (await one(
    q,
    "SELECT COALESCE(sum(amount),0)::bigint AS n FROM payments WHERE checkout_id=$1 AND provider='gift_card' AND status IN ('authorized','succeeded')",
    [checkout.id],
  ))!;
  return checkout.total - n;
}

export async function getCheckout(q: Q, storeId: string, id: string, token: string) {
  const row = await one(
    q,
    `SELECT id, status, email, lines, currency, subtotal, discount, shipping, tax, total, discounts, tax_lines AS "taxLines", discount_label AS "discountLabel", coupon_code AS "couponCode",
    shipping_label AS "shippingLabel", shipping_method_id AS "shippingMethodId", NULLIF(shipping_address,'{}') AS "shippingAddress", CASE WHEN billing_address ? 'name' THEN billing_address END AS "billingAddress", note, metadata, expires_at AS "expiresAt"
    FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3`,
    [storeId, id, sha256(token)],
  );
  if (!row) fail("CHECKOUT_NOT_FOUND", "Checkout not found");
  const cards = await many(
    q,
    `SELECT g.id, g.code_hint AS hint, p.amount FROM payments p JOIN gift_cards g ON g.id=p.gift_card_id WHERE p.checkout_id=$1 AND p.status IN ('authorized','succeeded') ORDER BY p.created_at, p.id`,
    [id],
  );
  const payment = await one(
    q,
    `SELECT id, provider, status, amount, failure FROM payments WHERE checkout_id=$1 AND provider<>'gift_card' ORDER BY created_at DESC, id LIMIT 1`,
    [id],
  );
  const order = await one(q, 'SELECT id, number, amount_due AS "amountDue" FROM orders WHERE store_id=$1 AND checkout_id=$2', [
    storeId,
    id,
  ]);
  return {
    ...row,
    lines: (row.lines as Line[]).map((l) => ({ ...l, kind: l.kind ?? "physical" })),
    requiresShipping: physical(row.lines).length > 0,
    giftCards: cards,
    amountDue: order ? 0 : row.total - cards.reduce((n, g) => n + g.amount, 0),
    payment: payment ?? null,
    order: order ?? null,
  };
}

/** Move an open checkout to expired/cancelled and give back its stock and gift card amounts. Caller must hold the row lock. */
export async function releaseCheckout(
  c: pg.PoolClient,
  checkout: { id: string; store_id: string; status: string; lines: Line[] },
  to: "expired" | "cancelled",
) {
  assertTransition(checkoutTransitions, checkout.status, to);
  await unreserve(c, checkout.store_id, physical(checkout.lines));
  await releaseCards(c, checkout.store_id, checkout.id);
  await c.query("UPDATE checkouts SET status=$2 WHERE id=$1", [checkout.id, to]);
}

const snapshot = (lines: CartLine[], shares?: { discount: number; tax: number }[]): Line[] =>
  lines.map(({ variantId, productId, sku, title, variantTitle, unitPrice, quantity, kind, metadata: m }, i) => ({
    variantId,
    productId,
    sku,
    title: variantTitle === "Default" ? title : `${title} - ${variantTitle}`,
    unitPrice,
    quantity,
    kind,
    ...shares?.[i],
    ...(Object.keys(m).length > 0 && { metadata: m }),
  }));
const fingerprint = (lines: CartLine[]) =>
  JSON.stringify(lines.map((l) => [l.variantId, l.quantity, l.unitPrice, l.weightGrams, l.kind, l.taxClass, l.metadata]));

export interface CheckoutServices extends PricingServices {
  plugins: PluginHost;
}
interface Draft {
  cartId: string;
  email: string;
  shippingAddress: Address | null;
  /** Only country and region when the customer gave no more than that. */
  billingAddress: Address | Place | null;
  shippingMethodId: string | null;
  couponCode: string | null;
  cardIds: string[];
  note: string | null;
  metadata: Record<string, string>;
  expectedTotal?: number;
}

/** Everything that talks to other systems: shipping quotes, tax services and plugin rules. Runs before the transaction, so it never holds a row lock. */
async function prepare(pool: Pool, services: CheckoutServices, storeId: string, access: CartAccess, d: Draft) {
  await requireCart(pool, storeId, d.cartId, access);
  const lines = await cartLines(pool, storeId, d.cartId);
  if (!lines.length) fail("CART_EMPTY", "Cart is empty");
  if (lines.some((l) => l.kind === "physical") && !(d.shippingAddress && d.shippingMethodId))
    fail("VALIDATION_ERROR", "A shipping address and a shipping method are required");
  const { currency } = (await one(pool, "SELECT currency FROM stores WHERE id=$1", [storeId]))!;
  const to = d.shippingAddress ?? d.billingAddress;
  // Without this check a customer could avoid the tax on files by leaving out the country.
  if (!to && lines.some((l) => l.kind === "digital") && !(await taxExempt(pool, storeId, access.customerId))) {
    const taxed = services.tax || (await one(pool, "SELECT 1 FROM tax_rates WHERE store_id=$1 AND rate_bps > 0 LIMIT 1", [storeId]));
    if (taxed) fail("VALIDATION_ERROR", "The country is required, because it decides the tax");
  }
  const outside = await outsideQuotes(services, storeId, lines, currency, to, d.shippingMethodId);
  await services.plugins.validateCheckout(pool, {
    storeId,
    customerId: access.customerId,
    email: d.email,
    shippingAddress: to,
    currency,
    subtotal: lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0),
    lines: snapshot(lines),
    metadata: d.metadata,
  });
  return { lines, to, ...outside };
}

/** Prices the cart again inside the transaction, reserves the stock and the gift card amounts, and saves everything as one unit. */
async function write(
  c: pg.PoolClient,
  storeId: string,
  access: CartAccess,
  d: Draft,
  seen: Awaited<ReturnType<typeof prepare>>,
  target: { id: string; tokenHash?: string },
) {
  const lines = await cartLines(c, storeId, d.cartId);
  if (fingerprint(lines) !== fingerprint(seen.lines))
    fail("PRICE_CHANGED", "The cart changed while checking out, please review it and try again");
  if (lines.some((l) => l.status !== "active")) fail("INVALID_PRODUCT_VARIANT", "A product in the cart is no longer available");
  const p = await priceLines(c, storeId, lines, {
    couponCode: d.couponCode,
    to: seen.to,
    shipping: seen.rate,
    shippingMethodId: d.shippingMethodId,
    taxRates: seen.taxRates,
    taxExempt: await taxExempt(c, storeId, access.customerId),
    email: d.email,
    ownCheckoutId: target.id,
    forCheckout: true,
  });
  const t = p.calc;
  if (d.expectedTotal !== undefined && d.expectedTotal !== t.total)
    fail("PRICE_CHANGED", "The total has changed, please review your order", { total: t.total });
  const items = snapshot(lines, t.lines);
  await reserve(c, storeId, physical(items));
  const values = [
    target.id,
    storeId,
    access.customerId,
    d.email,
    d.shippingAddress ?? {},
    d.billingAddress ?? d.shippingAddress ?? {},
    JSON.stringify(items),
    p.currency,
    t.subtotal,
    t.discount,
    t.shipping,
    t.tax,
    t.total,
    t.discounts.map((x) => x.label).join(", ") || null,
    p.shipping?.name ?? null,
    JSON.stringify(t.discounts),
    JSON.stringify(t.taxLines),
    p.shipping?.id ?? null,
    d.couponCode?.trim().toUpperCase() ?? null,
    d.note,
    d.metadata,
  ];
  if (target.tokenHash)
    await c.query(
      `INSERT INTO checkouts (id,store_id,customer_id,email,shipping_address,billing_address,lines,currency,subtotal,discount,shipping,tax,total,discount_label,shipping_label,discounts,tax_lines,
      shipping_method_id,coupon_code,note,metadata,cart_id,token_hash,status,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,'pending', now() + interval '30 minutes')`,
      [...values, d.cartId, target.tokenHash],
    );
  else {
    await c.query(
      `UPDATE checkouts SET customer_id=$3,email=$4,shipping_address=$5,billing_address=$6,lines=$7,currency=$8,subtotal=$9,discount=$10,shipping=$11,tax=$12,total=$13,discount_label=$14,shipping_label=$15,
      discounts=$16,tax_lines=$17,shipping_method_id=$18,coupon_code=$19,note=$20,metadata=$21, expires_at=now() + interval '30 minutes' WHERE id=$1 AND store_id=$2`,
      values,
    );
    await c.query("DELETE FROM checkout_discounts WHERE checkout_id=$1", [target.id]);
  }
  for (const x of t.discounts)
    await c.query("INSERT INTO checkout_discounts (checkout_id,coupon_id,store_id,label,amount) VALUES ($1,$2,$3,$4,$5)", [
      target.id,
      x.id,
      storeId,
      x.label,
      x.amount,
    ]);
  if (d.cardIds.length) await hold(c, { id: target.id, storeId, currency: p.currency }, d.cardIds, payableByCard(lines, t.total));
}

export interface CreateOptions {
  /**
   * The token is derived from the key and the caller's own secret. A repeated request, for example after the answer was lost on the way,
   * then finds the checkout it has already made instead of failing because the cart is taken.
   */
  repeat?: { key: string; secret: string };
  /** Given when an unfinished checkout of this cart may be cancelled to make room. */
  replace?: (checkoutId: string) => Promise<void>;
}
export async function createCheckout(
  pool: Pool,
  services: CheckoutServices,
  storeId: string,
  access: CartAccess,
  input: z.infer<typeof checkoutInput>,
  { repeat, replace }: CreateOptions = {},
) {
  const token = repeat?.secret
    ? createHmac("sha256", repeat.secret).update(`checkout\n${input.cartId}\n${repeat.key}`).digest("base64url")
    : newToken();
  const before =
    repeat &&
    (await one(pool, "SELECT id FROM checkouts WHERE store_id=$1 AND cart_id=$2 AND token_hash=$3", [
      storeId,
      input.cartId,
      sha256(token),
    ]));
  if (before) return { token, checkout: await getCheckout(pool, storeId, before.id, token) };
  if (replace) {
    await requireCart(pool, storeId, input.cartId, access);
    const open = "SELECT id FROM checkouts WHERE store_id=$1 AND cart_id=$2 AND status IN ('pending','awaiting_payment')";
    for (const other of await many(pool, open, [storeId, input.cartId])) await replace(other.id);
  }
  const id = newId("chk");
  const draft: Draft = {
    cartId: input.cartId,
    email: input.email.toLowerCase(),
    shippingAddress: input.shippingAddress ?? null,
    billingAddress: input.billingAddress ?? placeOf(input),
    shippingMethodId: input.shippingMethodId ?? null,
    couponCode: input.couponCode ?? null,
    note: input.note?.trim() || null,
    metadata: input.metadata,
    expectedTotal: input.expectedTotal,
    cardIds: await findCards(pool, storeId, { codes: input.giftCards, ids: input.giftCardIds, customerId: access.customerId }),
  };
  const seen = await prepare(pool, services, storeId, access, draft);
  const existing = await tx(pool, async (c) => {
    const cart = await requireCart(c, storeId, input.cartId, access, true);
    if (cart.customer_id && cart.customer_id !== access.customerId) fail("FORBIDDEN", "Cart belongs to another customer");
    const open = await one(c, "SELECT id, token_hash FROM checkouts WHERE cart_id=$1 AND status IN ('pending','awaiting_payment')", [
      cart.id,
    ]);
    // The same request arrived twice at the same moment, and the other copy was faster.
    if (open && repeat && open.token_hash === sha256(token)) return open.id as string;
    if (open) fail("CONFLICT", "This cart already has an open checkout; cancel it first");
    await write(c, storeId, access, draft, seen, { id, tokenHash: sha256(token) });
    await emit(c, storeId, "checkout.created", { checkout: await getCheckout(c, storeId, id, token) }, `checkout.created:${id}`);
    return id;
  });
  return { token, checkout: await getCheckout(pool, storeId, existing, token) };
}

/** Changes an open checkout as long as no payment was started. Prices, stock and gift cards are worked out again from scratch. */
export async function updateCheckout(
  pool: Pool,
  services: CheckoutServices,
  storeId: string,
  id: string,
  token: string,
  access: CartAccess,
  patch: z.infer<typeof checkoutPatch>,
) {
  const open = async (q: Q, lock: boolean) => {
    const co =
      (await one(q, `SELECT * FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3${lock ? " FOR UPDATE" : ""}`, [
        storeId,
        id,
        sha256(token),
      ])) ?? fail("CHECKOUT_NOT_FOUND", "Checkout not found");
    if (co.status === "expired" || co.expires_at <= new Date()) fail("CHECKOUT_EXPIRED", "Checkout has expired");
    if (co.status !== "pending")
      fail(
        "INVALID_STATE_TRANSITION",
        co.status === "awaiting_payment" ? "A payment was already started. Cancel the checkout to change it." : `Checkout is ${co.status}`,
      );
    return co;
  };
  const co = await open(pool, false);
  const kept = async () =>
    (
      await many(
        pool,
        "SELECT gift_card_id FROM payments WHERE checkout_id=$1 AND provider='gift_card' AND status='authorized' ORDER BY created_at, id",
        [id],
      )
    ).map((p) => p.gift_card_id as string);
  const empty = (v: object) => (Object.keys(v).length ? (v as Address) : null);
  const billing = patch.billingAddress === undefined ? empty(co.billing_address) : patch.billingAddress;
  const draft: Draft = {
    cartId: co.cart_id,
    email: (patch.email ?? co.email).toLowerCase(),
    shippingAddress: patch.shippingAddress === undefined ? empty(co.shipping_address) : patch.shippingAddress,
    // A new country replaces an earlier one, but never a whole address.
    billingAddress: billing && "name" in billing ? billing : (placeOf(patch) ?? billing),
    shippingMethodId: patch.shippingMethodId === undefined ? co.shipping_method_id : patch.shippingMethodId,
    couponCode: patch.couponCode === undefined ? co.coupon_code : patch.couponCode,
    note: patch.note === undefined ? co.note : patch.note,
    metadata: patch.metadata ?? co.metadata,
    expectedTotal: patch.expectedTotal,
    cardIds:
      patch.giftCards || patch.giftCardIds
        ? await findCards(pool, storeId, { codes: patch.giftCards ?? [], ids: patch.giftCardIds ?? [], customerId: access.customerId })
        : await kept(),
  };
  const seen = await prepare(pool, services, storeId, access, draft);
  await tx(pool, async (c) => {
    // The cart first, in the same order as payments.
    await requireCart(c, storeId, co.cart_id, access, true);
    const current = await open(c, true);
    await unreserve(c, storeId, physical(current.lines));
    await releaseCards(c, storeId, id);
    // A card that is not chosen again must not be charged if a payment arrives late.
    await c.query("UPDATE payments SET amount=0 WHERE checkout_id=$1 AND provider='gift_card'", [id]);
    await write(c, storeId, access, draft, seen, { id });
  });
  return getCheckout(pool, storeId, id, token);
}
