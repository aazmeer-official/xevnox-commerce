import type pg from "pg";
import { z } from "zod";
import { many, newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { CommerceError, fail } from "./errors.js";
import { emit } from "./events.js";
import { findCards, previewCards } from "./gift-cards.js";
import { bestPromotions, type Calculation, type PriceLine, type Promotion, type TaxRate } from "./pricing.js";
import type { Destination, Shipping, ShippingOption, ShippingRequest } from "./shipping.js";
import { storeMethods } from "./shipping.js";
import { providerTaxRates, storeTaxRates, type TaxProvider } from "./tax.js";

/** Proof that the caller may use a cart: its secret token, or the session of the customer who owns it. */
export interface CartAccess {
  token: string;
  customerId: string | null;
}

export async function createCart(pool: Pool, storeId: string, customerId: string | null) {
  const token = newToken();
  const { id, created } = await tx(pool, async (c) => {
    if (customerId) {
      await c.query("UPDATE carts SET status='expired' WHERE store_id=$1 AND customer_id=$2 AND status='active' AND expires_at <= now()", [
        storeId,
        customerId,
      ]);
      const own = await one(c, "SELECT id FROM carts WHERE store_id=$1 AND customer_id=$2 AND status='active'", [storeId, customerId]);
      if (own) return { id: own.id as string, created: false };
    }
    const row = await one(
      c,
      `INSERT INTO carts (id,store_id,token_hash,customer_id) VALUES ($1,$2,$3,$4)
      ON CONFLICT (store_id,customer_id) WHERE status='active' DO NOTHING RETURNING id`,
      [newId("cart"), storeId, sha256(token), customerId],
    );
    if (row) return { id: row.id as string, created: true };
    return {
      id: (await one(c, "SELECT id FROM carts WHERE store_id=$1 AND customer_id=$2 AND status='active'", [storeId, customerId]))
        .id as string,
      created: false,
    };
  });
  return { token: created ? token : null, cart: await readCart(pool, storeId, id) };
}

/** Loads an active cart and proves the caller may use it. Locks the row when lock is true. */
export async function requireCart(q: Q, storeId: string, cartId: string, access: CartAccess, lock = false) {
  const row = await one(
    q,
    `SELECT * FROM carts WHERE store_id=$1 AND id=$2 AND (token_hash=$3 OR customer_id=$4) AND status='active' AND expires_at > now()${lock ? " FOR UPDATE" : ""}`,
    [storeId, cartId, sha256(access.token), access.customerId],
  );
  if (!row) fail("CART_NOT_FOUND", "Cart not found");
  return row as { id: string; customer_id: string | null };
}

export type ProductKind = "physical" | "digital" | "gift_card";
export interface CartLine extends PriceLine {
  id: string;
  variantId: string;
  productId: string;
  slug: string;
  image: string | null;
  sku: string;
  title: string;
  variantTitle: string;
  available: number;
  weightGrams: number;
  status: string;
  kind: ProductKind;
  metadata: Record<string, string>;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
}
/** Files and gift cards never run out. */
export const AVAILABLE = "CASE WHEN p.kind='physical' THEN v.on_hand - v.reserved ELSE 999999 END";
/** A checkout that is still open holds goods, a coupon use and gift card money for its cart. There is never more than one per cart. */
export const OPEN_CHECKOUT = "k.status IN ('pending','awaiting_payment')";
/**
 * What one cart may take. The goods its own open checkout has reserved count as available to it, because the customer may come back from the
 * payment page to change something. Without this their own last piece would look sold out to them.
 */
const availableTo = (cart: string) => `CASE WHEN p.kind='physical' THEN v.on_hand - v.reserved + COALESCE((SELECT sum((l->>'quantity')::int)
  FROM checkouts k CROSS JOIN LATERAL jsonb_array_elements(k.lines) l WHERE k.cart_id=${cart} AND ${OPEN_CHECKOUT} AND l->>'variantId'=v.id),0)::int ELSE 999999 END`;
export async function cartLines(q: Q, storeId: string, cartId: string): Promise<CartLine[]> {
  return many<CartLine>(
    q,
    `SELECT i.id, i.metadata, v.id AS "variantId", p.id AS "productId", p.slug, p.images->>0 AS image, v.sku, p.title, v.title AS "variantTitle", v.price AS "unitPrice",
      i.quantity, ${availableTo("i.cart_id")} AS available, CASE WHEN p.kind='physical' THEN v.weight_grams ELSE 0 END AS "weightGrams", v.length_mm AS "lengthMm", v.width_mm AS "widthMm", v.height_mm AS "heightMm",
      p.category, category_path(p.store_id, p.category) AS categories, p.tags, p.kind, p.kind='gift_card' AS plain, p.tax_class AS "taxClass", CASE WHEN v.active THEN p.status ELSE 'archived' END AS status
    FROM cart_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id
    WHERE i.store_id=$1 AND i.cart_id=$2 ORDER BY v.sku, i.id`,
    [storeId, cartId],
  );
}
/** The same variant can be on two lines, for example with different engravings. Stock has to cover both. */
const wanted = (lines: CartLine[]) => {
  const total = new Map<string, number>();
  for (const l of lines) total.set(l.variantId, (total.get(l.variantId) ?? 0) + l.quantity);
  return total;
};
export async function readCart(q: Q, storeId: string, cartId: string) {
  const lines = await cartLines(q, storeId, cartId);
  const total = wanted(lines);
  const { currency } = await one(q, "SELECT currency FROM stores WHERE id=$1", [storeId]);
  return {
    id: cartId,
    currency,
    requiresShipping: lines.some((l) => l.kind === "physical"),
    items: lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      productId: l.productId,
      slug: l.slug,
      image: l.image,
      sku: l.sku,
      title: l.title,
      variantTitle: l.variantTitle,
      kind: l.kind,
      metadata: l.metadata,
      unitPrice: l.unitPrice,
      quantity: l.quantity,
      available: l.status === "active" ? l.available : 0,
      purchasable: l.status === "active" && l.available >= total.get(l.variantId)!,
    })),
    subtotal: lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0),
  };
}

/** Details of one line, such as an engraving. Sent along to the order, never used for prices. */
export const itemMetadata = z
  .record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/, "Use letters, digits, dashes and underscores"), z.string().max(500))
  .refine((m) => Object.keys(m).length <= 10, "At most 10 fields");
const giftRecipient = z
  .object({ recipientEmail: z.email().optional(), recipientName: z.string().max(200).optional(), message: z.string().max(500).optional() })
  .strict();

async function requireSellable(
  c: pg.PoolClient,
  storeId: string,
  cartId: string,
  variantId: string,
): Promise<{ available: number; kind: ProductKind }> {
  const v = await one(
    c,
    `SELECT ${availableTo("$3")} AS available, v.active, p.status, p.kind FROM variants v JOIN products p ON p.id=v.product_id WHERE v.store_id=$1 AND v.id=$2`,
    [storeId, variantId, cartId],
  );
  if (!v?.active || v.status !== "active") fail("INVALID_PRODUCT_VARIANT", "Product variant is not available");
  return v;
}
/** Checks all lines of a variant together, after the change was made and before it is committed. */
async function assertCovered(c: pg.PoolClient, storeId: string, cartId: string, variantId: string) {
  const { available } = await requireSellable(c, storeId, cartId, variantId);
  const { n } = await one(c, "SELECT COALESCE(sum(quantity),0)::int AS n FROM cart_items WHERE cart_id=$1 AND variant_id=$2", [
    cartId,
    variantId,
  ]);
  if (n > 999) fail("VALIDATION_ERROR", "Quantity limit is 999");
  if (n > available) fail("INSUFFICIENT_STOCK", "Not enough stock", { variantId, available });
}
/** Every change keeps the cart alive for another 30 days. */
const touch = (c: Q, cartId: string) =>
  c.query("UPDATE carts SET updated_at=now(), expires_at=now() + interval '30 days' WHERE id=$1", [cartId]);
async function finish(c: Q, storeId: string, cartId: string) {
  await touch(c, cartId);
  const cart = await readCart(c, storeId, cartId);
  await emit(c, storeId, "cart.updated", { cart });
  return cart;
}

export async function addItem(
  pool: Pool,
  storeId: string,
  cartId: string,
  access: CartAccess,
  input: { productId?: string; variantId?: string; quantity: number; metadata?: Record<string, string> },
) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, access, true);
    let variantId = input.variantId;
    if (!variantId) {
      const rows = await many(c, "SELECT id FROM variants WHERE store_id=$1 AND product_id=$2 AND active LIMIT 2", [
        storeId,
        input.productId,
      ]);
      if (rows.length !== 1) fail("INVALID_PRODUCT_VARIANT", rows.length ? "Choose a variant for this product" : "Product not found");
      variantId = rows[0].id as string;
    }
    const { kind } = await requireSellable(c, storeId, cartId, variantId);
    const metadata = input.metadata ?? {};
    if (kind === "gift_card") giftRecipient.parse(metadata);
    const { n } = await one(c, "SELECT count(*)::int AS n FROM cart_items WHERE cart_id=$1", [cartId]);
    if (n >= 100) fail("VALIDATION_ERROR", "A cart can hold at most 100 different items");
    const same = await one(c, "SELECT id, quantity FROM cart_items WHERE cart_id=$1 AND variant_id=$2 AND metadata=$3::jsonb", [
      cartId,
      variantId,
      metadata,
    ]);
    if ((same?.quantity ?? 0) + input.quantity > 999) fail("VALIDATION_ERROR", "Quantity limit is 999");
    if (same) await c.query("UPDATE cart_items SET quantity=quantity+$2 WHERE id=$1", [same.id, input.quantity]);
    else
      await c.query("INSERT INTO cart_items (id,store_id,cart_id,variant_id,quantity,metadata) VALUES ($1,$2,$3,$4,$5,$6)", [
        newId("item"),
        storeId,
        cartId,
        variantId,
        input.quantity,
        metadata,
      ]);
    await assertCovered(c, storeId, cartId, variantId);
    return finish(c, storeId, cartId);
  });
}
export async function setQuantity(pool: Pool, storeId: string, cartId: string, access: CartAccess, itemId: string, quantity: number) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, access, true);
    const item = await one(c, "UPDATE cart_items SET quantity=$3 WHERE id=$1 AND cart_id=$2 RETURNING variant_id", [
      itemId,
      cartId,
      quantity,
    ]);
    if (!item) fail("NOT_FOUND", "Cart item not found");
    await assertCovered(c, storeId, cartId, item.variant_id);
    return finish(c, storeId, cartId);
  });
}
export async function removeItems(pool: Pool, storeId: string, cartId: string, access: CartAccess, itemId?: string) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, access, true);
    await c.query("DELETE FROM cart_items WHERE cart_id=$1 AND ($2::text IS NULL OR id=$2)", [cartId, itemId ?? null]);
    return finish(c, storeId, cartId);
  });
}

/**
 * Called after login. Moves the guest cart into the customer's own cart, or adopts it if they have none.
 * Quantities are added together and capped at what is in stock. Returns null when there is nothing to keep.
 */
export async function mergeCart(pool: Pool, storeId: string, customerId: string, guest: { id: string; token: string } | null) {
  return tx(pool, async (c) => {
    // One merge per customer at a time. Without this, two devices signing in together could both adopt their guest cart.
    await c.query("SELECT 1 FROM customers WHERE store_id=$1 AND id=$2 FOR NO KEY UPDATE", [storeId, customerId]);
    await c.query("UPDATE carts SET status='expired' WHERE store_id=$1 AND customer_id=$2 AND status='active' AND expires_at <= now()", [
      storeId,
      customerId,
    ]);
    // Locked in id order, so this cannot deadlock with changes to the same carts.
    const rows = await many(
      c,
      `SELECT id, customer_id FROM carts WHERE store_id=$1 AND status='active' AND expires_at > now()
      AND (customer_id=$2 OR (id=$3 AND token_hash=$4 AND customer_id IS NULL)) ORDER BY id FOR UPDATE`,
      [storeId, customerId, guest?.id ?? null, sha256(guest?.token ?? "")],
    );
    const own = rows.find((r) => r.customer_id === customerId);
    const from = rows.find((r) => r.customer_id === null);
    if (!own && !from) return null;
    if (!own) {
      await c.query("UPDATE carts SET customer_id=$2 WHERE id=$1", [from.id, customerId]);
      return readCart(c, storeId, from.id);
    }
    if (from) {
      const key = (l: CartLine) => `${l.variantId} ${JSON.stringify(Object.entries(l.metadata).sort())}`;
      const ownLines = await cartLines(c, storeId, own.id);
      const mine = new Map(ownLines.map((l) => [key(l), l]));
      const total = wanted(ownLines);
      for (const l of await cartLines(c, storeId, from.id)) {
        const more = Math.min(l.quantity, Math.min(l.available, 999) - (total.get(l.variantId) ?? 0));
        if (l.status !== "active" || more <= 0) continue;
        total.set(l.variantId, (total.get(l.variantId) ?? 0) + more);
        const same = mine.get(key(l));
        if (same) await c.query("UPDATE cart_items SET quantity=quantity+$2 WHERE id=$1", [same.id, more]);
        else
          await c.query("INSERT INTO cart_items (id,store_id,cart_id,variant_id,quantity,metadata) VALUES ($1,$2,$3,$4,$5,$6)", [
            newId("item"),
            storeId,
            own.id,
            l.variantId,
            more,
            l.metadata,
          ]);
      }
      await c.query("UPDATE carts SET status='merged' WHERE id=$1", [from.id]);
      await touch(c, own.id);
    }
    return readCart(c, storeId, own.id);
  });
}

// ---- Pricing shared by quotes and checkout, so a quote can never disagree with the charge ----
const PROMO = `id, code, title, type, value, min_subtotal AS "minSubtotal", max_discount AS "maxDiscount", usage_limit AS "usageLimit",
  per_customer_limit AS "perCustomerLimit", starts_at AS "startsAt", expires_at AS "expiresAt", active, automatic, category, tag, product_ids AS "productIds", combinable`;
type StoredPromotion = Promotion & {
  id: string;
  code: string | null;
  title: string;
  label: string;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  automatic: boolean;
};
const labelled = (p: StoredPromotion): StoredPromotion => ({ ...p, label: p.title || p.code || "Promotion" });
export interface Priced {
  calc: Calculation;
  currency: string;
  coupon: string | null;
  shipping: ShippingOption | null;
  taxInclusive: boolean;
}
export interface PriceOptions {
  couponCode?: string | null;
  to?: Destination | null;
  /** A rate from a shipping plugin, asked for beforehand. */
  shipping?: ShippingOption | null;
  shippingMethodId?: string | null;
  /** Rates from a tax plugin, asked for beforehand. */
  taxRates?: TaxRate[] | null;
  taxExempt?: boolean;
  email?: string;
  /** The open checkout of the same cart. Its own use of a coupon does not count against the customer. */
  ownCheckoutId?: string;
  forCheckout: boolean;
}

/** When a use is about to be counted, the caller holds the row lock of the coupon. */
async function assertUsesLeft(
  q: Q,
  coupon: Pick<StoredPromotion, "id" | "usageLimit" | "perCustomerLimit">,
  email: string | undefined,
  ownCheckoutId = "",
) {
  const used = async (extra: string, params: unknown[]) =>
    (
      await one(
        q,
        `SELECT count(*)::int AS n FROM checkout_discounts d JOIN checkouts k ON k.id=d.checkout_id
      WHERE d.coupon_id=$1 AND k.id<>$2 AND k.status IN ('pending','awaiting_payment','completed')${extra}`,
        [coupon.id, ownCheckoutId, ...params],
      )
    ).n as number;
  if (coupon.usageLimit !== null && (await used("", [])) >= coupon.usageLimit) fail("INVALID_COUPON", "Coupon usage limit reached");
  if (coupon.perCustomerLimit !== null && email && (await used(" AND k.email=$3", [email.toLowerCase()])) >= coupon.perCustomerLimit)
    fail("INVALID_COUPON", "You have already used this coupon");
}
/** For a checkout that had ended and is paid after all. Its coupon was free for others in the meantime. */
export async function claimCouponsAgain(c: Q, checkout: { id: string; email: string }) {
  const coupons = await many<StoredPromotion>(
    c,
    `SELECT ${PROMO} FROM coupons WHERE id IN (SELECT coupon_id FROM checkout_discounts WHERE checkout_id=$1)
    AND (usage_limit IS NOT NULL OR per_customer_limit IS NOT NULL) ORDER BY id FOR UPDATE`,
    [checkout.id],
  );
  for (const coupon of coupons) await assertUsesLeft(c, coupon, checkout.email, checkout.id);
}

export async function priceLines(q: Q, storeId: string, lines: CartLine[], o: PriceOptions): Promise<Priced> {
  const store = await one(q, "SELECT currency, tax_inclusive FROM stores WHERE id=$1", [storeId]);
  let coupon: StoredPromotion | null = null;
  if (o.couponCode) {
    const read = (lock = "") =>
      one<StoredPromotion>(q, `SELECT ${PROMO} FROM coupons WHERE store_id=$1 AND code=$2${lock}`, [
        storeId,
        o.couponCode!.trim().toUpperCase(),
      ]);
    let found = await read();
    // At checkout the row lock lets one order at a time count the uses, so a limit cannot be exceeded. Without a limit nobody has to wait.
    if (o.forCheckout && found && (found.usageLimit !== null || found.perCustomerLimit !== null)) found = await read(" FOR UPDATE");
    if (!found) fail("INVALID_COUPON", "Coupon not found");
    coupon = labelled(found);
    await assertUsesLeft(q, coupon, o.email, o.ownCheckoutId);
  }
  const automatic = (
    await many<StoredPromotion>(q, `SELECT ${PROMO} FROM coupons WHERE store_id=$1 AND automatic AND active ORDER BY created_at, id`, [
      storeId,
    ])
  ).map(labelled);
  const physical = lines.some((l) => l.kind === "physical");
  let shipping = physical ? (o.shipping ?? null) : null;
  if (physical && !shipping && o.shippingMethodId && o.to) {
    const weight = lines.reduce((n, l) => n + l.weightGrams * l.quantity, 0);
    shipping =
      (await storeMethods(q, storeId, o.to, weight)).find((m) => m.id === o.shippingMethodId) ??
      fail("SHIPPING_UNAVAILABLE", "Shipping method is not available for this address");
  }
  const taxRates = o.taxExempt || !o.to ? [] : (o.taxRates ?? (await storeTaxRates(q, storeId, o.to)));
  const { result, promotions } = bestPromotions({ lines, shipping, taxRates, taxInclusive: store.tax_inclusive }, coupon, automatic);
  return {
    calc: result,
    currency: store.currency,
    shipping,
    taxInclusive: store.tax_inclusive,
    coupon: coupon && promotions.includes(coupon) ? coupon.code : null,
  };
}

export function shippingRequest(lines: CartLine[], currency: string, to: Destination): ShippingRequest {
  const goods = lines.filter((l) => l.kind === "physical");
  return {
    country: to.country,
    region: to.region,
    city: to.city,
    postalCode: to.postalCode,
    currency,
    subtotal: goods.reduce((n, l) => n + l.unitPrice * l.quantity, 0),
    weightGrams: goods.reduce((n, l) => n + l.weightGrams * l.quantity, 0),
    items: goods.map(({ variantId, sku, quantity, unitPrice, weightGrams, lengthMm, widthMm, heightMm }) => ({
      variantId,
      sku,
      quantity,
      unitPrice,
      weightGrams,
      lengthMm,
      widthMm,
      heightMm,
    })),
  };
}
export interface PricingServices {
  shipping: Shipping;
  tax?: TaxProvider;
  log: (message: string) => void;
}
/** Asks plugins for shipping and tax. Always called before a transaction starts, so a slow service holds no locks. */
export async function outsideQuotes(
  services: PricingServices,
  storeId: string,
  lines: CartLine[],
  currency: string,
  to: Destination | null,
  shippingMethodId?: string | null,
) {
  const rate =
    to && shippingMethodId && services.shipping.isProviderRate(shippingMethodId) && lines.some((l) => l.kind === "physical")
      ? await services.shipping.providerRate(storeId, shippingMethodId, shippingRequest(lines, currency, to))
      : null;
  const taxRates =
    to && services.tax
      ? await providerTaxRates(
          services.tax,
          {
            ...to,
            storeId,
            currency,
            lines: lines.map((l) => ({
              variantId: l.variantId,
              taxClass: l.taxClass ?? "standard",
              unitPrice: l.unitPrice,
              quantity: l.quantity,
            })),
          },
          services.log,
        )
      : null;
  return { rate, taxRates };
}
export const taxExempt = async (q: Q, storeId: string, customerId: string | null): Promise<boolean> =>
  !!customerId && !!(await one(q, "SELECT tax_exempt FROM customers WHERE store_id=$1 AND id=$2", [storeId, customerId]))?.tax_exempt;
/** Gift cards are money, so they cannot be used to buy more gift cards. */
export const payableByCard = (lines: PriceLine[], total: number) =>
  Math.max(0, total - lines.reduce((n, l) => n + (l.plain ? l.unitPrice * l.quantity : 0), 0));

export interface QuoteInput {
  couponCode?: string;
  country?: string;
  region?: string;
  city?: string;
  postalCode?: string;
  shippingMethodId?: string;
  email?: string;
  giftCards?: string[];
  giftCardIds?: string[];
}
/** Full totals for a cart without reserving anything. Used to preview coupons, tax, shipping and gift cards. */
export async function quoteCart(pool: Pool, services: PricingServices, storeId: string, cartId: string, access: CartAccess, o: QuoteInput) {
  await requireCart(pool, storeId, cartId, access);
  const lines = await cartLines(pool, storeId, cartId);
  if (o.shippingMethodId && !o.country) throw new CommerceError("VALIDATION_ERROR", "country is required with shippingMethodId");
  const to = o.country ? { country: o.country, region: o.region, city: o.city, postalCode: o.postalCode } : null;
  const { currency } = await one(pool, "SELECT currency FROM stores WHERE id=$1", [storeId]);
  const { rate, taxRates } = await outsideQuotes(services, storeId, lines, currency, to, o.shippingMethodId);
  const own = await one(pool, `SELECT k.id FROM checkouts k WHERE k.cart_id=$1 AND ${OPEN_CHECKOUT}`, [cartId]);
  const p = await priceLines(pool, storeId, lines, {
    ...o,
    to,
    ownCheckoutId: own?.id,
    shipping: rate,
    taxRates,
    taxExempt: await taxExempt(pool, storeId, access.customerId),
    forCheckout: false,
  });
  const { lines: _shares, ...calc } = p.calc;
  const ids = await findCards(pool, storeId, { codes: o.giftCards ?? [], ids: o.giftCardIds ?? [], customerId: access.customerId });
  const giftCards = await previewCards(pool, storeId, ids, payableByCard(lines, calc.total), currency, own?.id);
  return {
    currency: p.currency,
    ...calc,
    taxInclusive: p.taxInclusive,
    discountLabel: calc.discounts.map((d) => d.label).join(", ") || null,
    couponApplied: !!o.couponCode && p.coupon !== null,
    giftCards,
    amountDue: calc.total - giftCards.reduce((n, g) => n + g.amount, 0),
  };
}

/** Idle carts of signed-in customers. No marketing email is sent: that needs the customer's consent. */
export async function abandonedCarts(q: Q, storeId: string, idleHours: number, limit: number) {
  return many(
    q,
    `SELECT c.id, cu.email, cu.name, c.updated_at AS "updatedAt",
      json_agg(json_build_object('sku',v.sku,'title',p.title,'quantity',i.quantity,'unitPrice',v.price) ORDER BY v.sku) AS items, sum(i.quantity*v.price)::bigint AS subtotal
    FROM carts c JOIN customers cu ON cu.store_id=c.store_id AND cu.id=c.customer_id JOIN cart_items i ON i.cart_id=c.id JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id
    WHERE c.store_id=$1 AND c.status='active' AND c.expires_at > now() AND c.updated_at < now() - make_interval(hours => $2) GROUP BY c.id, cu.email, cu.name ORDER BY c.updated_at DESC LIMIT $3`,
    [storeId, idleHours, limit],
  );
}
