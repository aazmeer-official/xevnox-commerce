import type pg from "pg";
import { many, newId, newToken, one, sha256, tx, type Pool, type Q } from "./db.js";
import { fail } from "./errors.js";
import { computeTotals } from "./pricing.js";

export async function createCart(pool: Pool, storeId: string, customerId: string | null) {
  const id = newId("cart");
  const token = newToken();
  await pool.query("INSERT INTO carts (id,store_id,token_hash,customer_id) VALUES ($1,$2,$3,$4)", [id, storeId, sha256(token), customerId]);
  return { token, cart: await readCart(pool, storeId, id) };
}

/** Loads an active cart and proves the caller holds its token. Locks the row when lock is true. */
export async function requireCart(q: Q, storeId: string, cartId: string, token: string, lock = false) {
  const row = await one(q, `SELECT * FROM carts WHERE store_id=$1 AND id=$2 AND token_hash=$3 AND status='active' AND expires_at > now()${lock ? " FOR UPDATE" : ""}`,
    [storeId, cartId, sha256(token)]);
  if (!row) fail("CART_NOT_FOUND", "Cart not found");
  return row as { id: string; customer_id: string | null };
}

export interface CartLine { id: string; variantId: string; sku: string; title: string; unitPrice: number; quantity: number; available: number; status: string }
export async function cartLines(q: Q, storeId: string, cartId: string): Promise<CartLine[]> {
  return many<CartLine>(q, `SELECT i.id, v.id AS "variantId", v.sku, p.title || ' - ' || v.title AS title, v.price AS "unitPrice",
      i.quantity, v.on_hand - v.reserved AS available, p.status
    FROM cart_items i JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id
    JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id
    WHERE i.store_id=$1 AND i.cart_id=$2 ORDER BY v.sku`, [storeId, cartId]);
}
export async function readCart(q: Q, storeId: string, cartId: string) {
  const items = await cartLines(q, storeId, cartId);
  const { currency } = await one(q, "SELECT currency FROM stores WHERE id=$1", [storeId]);
  return { id: cartId, currency, items, subtotal: computeTotals({ lines: items }).subtotal };
}

async function assertAvailable(c: pg.PoolClient, storeId: string, variantId: string, quantity: number) {
  const v = await one(c, `SELECT v.on_hand - v.reserved AS available, p.status FROM variants v JOIN products p ON p.id=v.product_id
    WHERE v.store_id=$1 AND v.id=$2`, [storeId, variantId]);
  if (!v || v.status !== "active") fail("INVALID_PRODUCT_VARIANT", "Product variant is not available");
  if (quantity > v.available) fail("INSUFFICIENT_STOCK", "Not enough stock", { variantId, available: v.available });
}

export async function addItem(pool: Pool, storeId: string, cartId: string, token: string, input: { productId?: string; variantId?: string; quantity: number }) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, token, true);
    let variantId = input.variantId;
    if (!variantId) {
      const rows = await many(c, "SELECT id FROM variants WHERE store_id=$1 AND product_id=$2 LIMIT 2", [storeId, input.productId]);
      if (rows.length !== 1) fail("INVALID_PRODUCT_VARIANT", rows.length ? "Choose a variant for this product" : "Product not found");
      variantId = rows[0].id as string;
    }
    const existing = await one(c, "SELECT quantity FROM cart_items WHERE cart_id=$1 AND variant_id=$2", [cartId, variantId]);
    const quantity = (existing?.quantity ?? 0) + input.quantity;
    if (quantity > 999) fail("VALIDATION_ERROR", "Quantity limit is 999");
    await assertAvailable(c, storeId, variantId, quantity);
    await c.query(`INSERT INTO cart_items (id,store_id,cart_id,variant_id,quantity) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (cart_id,variant_id) DO UPDATE SET quantity=EXCLUDED.quantity`, [newId("item"), storeId, cartId, variantId, quantity]);
    return readCart(c, storeId, cartId);
  });
}
export async function setQuantity(pool: Pool, storeId: string, cartId: string, token: string, itemId: string, quantity: number) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, token, true);
    const item = await one(c, "SELECT variant_id FROM cart_items WHERE id=$1 AND cart_id=$2", [itemId, cartId]);
    if (!item) fail("NOT_FOUND", "Cart item not found");
    await assertAvailable(c, storeId, item.variant_id, quantity);
    await c.query("UPDATE cart_items SET quantity=$2 WHERE id=$1", [itemId, quantity]);
    return readCart(c, storeId, cartId);
  });
}
export async function removeItems(pool: Pool, storeId: string, cartId: string, token: string, itemId?: string) {
  return tx(pool, async (c) => {
    await requireCart(c, storeId, cartId, token, true);
    await c.query("DELETE FROM cart_items WHERE cart_id=$1 AND ($2::text IS NULL OR id=$2)", [cartId, itemId ?? null]);
    return readCart(c, storeId, cartId);
  });
}
