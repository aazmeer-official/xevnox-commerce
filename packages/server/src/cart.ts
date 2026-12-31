import type pg from "pg";
import { many, newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { CommerceError, fail } from "./errors.js";
import { bestPromotion, type PriceLine, type Promotion, type Totals } from "./pricing.js";
import type { Shipping, ShippingOption, ShippingRequest } from "./shipping.js";
import { storeMethods } from "./shipping.js";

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
}
export async function cartLines(q: Q, storeId: string, cartId: string): Promise<CartLine[]> {
  return many<CartLine>(
    q,
    `SELECT i.id, v.id AS "variantId", p.id AS "productId", p.slug, p.images->>0 AS image, v.sku, p.title, v.title AS "variantTitle", v.price AS "unitPrice",
      i.quantity, v.on_hand - v.reserved AS available, v.weight_grams AS "weightGrams", p.category, p.tags, CASE WHEN v.active THEN p.status ELSE 'archived' END AS status
    FROM cart_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id
    JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id
    WHERE i.store_id=$1 AND i.cart_id=$2 ORDER BY v.sku`,
    [storeId, cartId],
  );
}
const publicLine = ({ category: _c, tags: _t, weightGrams: _w, status, available, ...l }: CartLine) => ({
  ...l,
  available: status === "active" ? available : 0,
  purchasable: status === "active" && available >= l.quantity,
});
export async function readCart(q: Q, storeId: string, cartId: string) {
  const lines = await cartLines(q, storeId, cartId);
  const { currency } = await one(q, "SELECT currency FROM stores WHERE id=$1", [storeId]);
  return { id: cartId, currency, items: lines.map(publicLine), subtotal: lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0) };
}

async function assertAvailable(c: pg.PoolClient, storeId: string, variantId: string, quantity: number) {
  const v = await one(
    c,
    `SELECT v.on_hand - v.reserved AS available, v.active, p.status FROM variants v JOIN products p ON p.id=v.product_id
    WHERE v.store_id=$1 AND v.id=$2`,
    [storeId, variantId],
  );
  if (!v?.active || v.status !== "active") fail("INVALID_PRODUCT_VARIANT", "Product variant is not available");
  if (quantity > v.available) fail("INSUFFICIENT_STOCK", "Not enough stock", { variantId, available: v.available });
}
/** Every change keeps the cart alive for another 30 days. */
const touch = (c: Q, cartId: string) =>
  c.query("UPDATE carts SET updated_at=now(), expires_at=now() + interval '30 days' WHERE id=$1", [cartId]);
const putItem = (c: Q, storeId: string, cartId: string, variantId: string, quantity: number) =>
  c.query(
    `INSERT INTO cart_items (id,store_id,cart_id,variant_id,quantity) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (cart_id,variant_id) DO UPDATE SET quantity=EXCLUDED.quantity`,
    [newId("item"), storeId, cartId, variantId, quantity],
  );

export async function addItem(
  pool: Pool,
  storeId: string,
  cartId: string,
  access: CartAccess,
  input: { productId?: string; variantId?: string; quantity: number },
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
    const existing = await one(c, "SELECT quantity FROM cart_items WHERE cart_id=$1 AND variant_id=$2", [cartId, variantId]);
    const quantity = (existing?.quantity ?? 0) + input.quantity;
    if (quantity > 999) fail("VALIDATION_ERROR", "Quantity limit is 999");
    await assertAvailable(c, storeId, variantId, quantity);
    await putItem(c, storeId, cartId, variantId, quantity);
    await touch(c, cartId);
    return readCart(c, storeId, cartId);
  });
}
export async function setQuantity(pool: Pool, storeId: string, cartId: string, access: CartAccess, itemId: string, quantity: number) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, access, true);
    const item = await one(c, "SELECT variant_id FROM cart_items WHERE id=$1 AND cart_id=$2", [itemId, cartId]);
    if (!item) fail("NOT_FOUND", "Cart item not found");
    await assertAvailable(c, storeId, item.variant_id, quantity);
    await c.query("UPDATE cart_items SET quantity=$2 WHERE id=$1", [itemId, quantity]);
    await touch(c, cartId);
    return readCart(c, storeId, cartId);
  });
}
export async function removeItems(pool: Pool, storeId: string, cartId: string, access: CartAccess, itemId?: string) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, access, true);
    await c.query("DELETE FROM cart_items WHERE cart_id=$1 AND ($2::text IS NULL OR id=$2)", [cartId, itemId ?? null]);
    await touch(c, cartId);
    return readCart(c, storeId, cartId);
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
      const mine = new Map((await cartLines(c, storeId, own.id)).map((l) => [l.variantId, l.quantity]));
      for (const l of await cartLines(c, storeId, from.id)) {
        const quantity = Math.min((mine.get(l.variantId) ?? 0) + l.quantity, l.available, 999);
        if (l.status === "active" && quantity > (mine.get(l.variantId) ?? 0)) await putItem(c, storeId, own.id, l.variantId, quantity);
      }
      await c.query("UPDATE carts SET status='merged' WHERE id=$1", [from.id]);
      await touch(c, own.id);
    }
    return readCart(c, storeId, own.id);
  });
}

// ---- Pricing shared by quotes and checkout, so a quote can never disagree with the charge ----
const PROMO = `id, code, title, type, value, min_subtotal AS "minSubtotal", max_discount AS "maxDiscount", usage_limit AS "usageLimit",
  per_customer_limit AS "perCustomerLimit", starts_at AS "startsAt", expires_at AS "expiresAt", active, automatic, category, tag`;
type StoredPromotion = Promotion & {
  id: string;
  code: string | null;
  title: string;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  automatic: boolean;
};
export interface Priced {
  totals: Totals;
  currency: string;
  promotion: { id: string; label: string; code: string | null } | null;
  shipping: ShippingOption | null;
  taxInclusive: boolean;
}

export async function priceLines(
  q: Q,
  storeId: string,
  lines: CartLine[],
  o: {
    couponCode?: string;
    country?: string;
    shipping?: ShippingOption | null;
    shippingMethodId?: string;
    email?: string;
    forCheckout: boolean;
  },
): Promise<Priced> {
  const store = await one(q, "SELECT currency, tax_inclusive FROM stores WHERE id=$1", [storeId]);
  let coupon: StoredPromotion | null = null;
  if (o.couponCode) {
    // At checkout the row lock serialises concurrent orders so a usage limit cannot be exceeded.
    coupon =
      (await one<StoredPromotion>(q, `SELECT ${PROMO} FROM coupons WHERE store_id=$1 AND code=$2${o.forCheckout ? " FOR UPDATE" : ""}`, [
        storeId,
        o.couponCode.trim().toUpperCase(),
      ])) ?? null;
    if (!coupon) fail("INVALID_COUPON", "Coupon not found");
    const used = (extra: string, params: unknown[]) =>
      one(
        q,
        `SELECT count(*)::int AS n FROM checkouts WHERE coupon_id=$1 AND status IN ('pending','awaiting_payment','completed')${extra}`,
        params,
      );
    if (coupon.usageLimit !== null && (await used("", [coupon.id])).n >= coupon.usageLimit)
      fail("INVALID_COUPON", "Coupon usage limit reached");
    if (
      coupon.perCustomerLimit !== null &&
      o.email &&
      (await used(" AND email=$2", [coupon.id, o.email.toLowerCase()])).n >= coupon.perCustomerLimit
    )
      fail("INVALID_COUPON", "You have already used this coupon");
  }
  const automatic = await many<StoredPromotion>(
    q,
    `SELECT ${PROMO} FROM coupons WHERE store_id=$1 AND automatic AND active ORDER BY created_at, id`,
    [storeId],
  );
  let shipping = o.shipping ?? null;
  if (!shipping && o.shippingMethodId && o.country) {
    const weight = lines.reduce((n, l) => n + l.weightGrams * l.quantity, 0);
    shipping =
      (await storeMethods(q, storeId, o.country, weight)).find((m) => m.id === o.shippingMethodId) ??
      fail("SHIPPING_UNAVAILABLE", "Shipping method is not available for this address");
  }
  const tax = o.country ? await one(q, "SELECT rate_bps FROM tax_rates WHERE store_id=$1 AND country=$2", [storeId, o.country]) : null;
  const { promotion, totals } = bestPromotion(
    { lines, shipping, taxBps: tax?.rate_bps ?? 0, taxInclusive: store.tax_inclusive },
    coupon,
    automatic,
  );
  return {
    totals,
    currency: store.currency,
    shipping,
    taxInclusive: store.tax_inclusive,
    promotion: promotion && { id: promotion.id, label: promotion.title || promotion.code || "Promotion", code: promotion.code },
  };
}

export function shippingRequest(
  lines: CartLine[],
  currency: string,
  to: { country: string; region?: string; city?: string; postalCode?: string },
): ShippingRequest {
  return {
    country: to.country,
    region: to.region,
    city: to.city,
    postalCode: to.postalCode,
    currency,
    subtotal: lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0),
    weightGrams: lines.reduce((n, l) => n + l.weightGrams * l.quantity, 0),
    items: lines.map(({ variantId, sku, quantity, unitPrice, weightGrams }) => ({ variantId, sku, quantity, unitPrice, weightGrams })),
  };
}

/** Full totals for a cart without reserving anything. Used to preview coupons, tax and shipping. */
export async function quoteCart(
  pool: Pool,
  shippingService: Shipping,
  storeId: string,
  cartId: string,
  access: CartAccess,
  o: {
    couponCode?: string;
    country?: string;
    region?: string;
    city?: string;
    postalCode?: string;
    shippingMethodId?: string;
    email?: string;
  },
) {
  await requireCart(pool, storeId, cartId, access);
  const lines = await cartLines(pool, storeId, cartId);
  let shipping: ShippingOption | null = null;
  if (o.shippingMethodId && !o.country) throw new CommerceError("VALIDATION_ERROR", "country is required with shippingMethodId");
  if (o.shippingMethodId && shippingService.isProviderRate(o.shippingMethodId)) {
    const { currency } = await one(pool, "SELECT currency FROM stores WHERE id=$1", [storeId]);
    shipping = await shippingService.providerRate(o.shippingMethodId, shippingRequest(lines, currency, { ...o, country: o.country! }));
  }
  const p = await priceLines(pool, storeId, lines, { ...o, shipping, forCheckout: false });
  return {
    currency: p.currency,
    ...p.totals,
    taxInclusive: p.taxInclusive,
    discountLabel: p.promotion?.label ?? null,
    couponApplied: !!o.couponCode && p.promotion?.code === o.couponCode.trim().toUpperCase(),
  };
}

/** Idle carts of signed-in customers. No marketing email is sent: that needs the customer's consent. */
export async function abandonedCarts(q: Q, storeId: string, idleHours: number, limit: number) {
  return many(
    q,
    `SELECT c.id, cu.email, cu.name, c.updated_at AS "updatedAt",
      json_agg(json_build_object('sku',v.sku,'title',p.title,'quantity',i.quantity,'unitPrice',v.price) ORDER BY v.sku) AS items, sum(i.quantity*v.price)::bigint AS subtotal
    FROM carts c JOIN customers cu ON cu.store_id=c.store_id AND cu.id=c.customer_id JOIN cart_items i ON i.cart_id=c.id
    JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id
    WHERE c.store_id=$1 AND c.status='active' AND c.expires_at > now() AND c.updated_at < now() - make_interval(hours => $2)
    GROUP BY c.id, cu.email, cu.name ORDER BY c.updated_at DESC LIMIT $3`,
    [storeId, idleHours, limit],
  );
}
