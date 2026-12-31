import { z } from "zod";
import { many, newId, one, tx, type Pool, type Q } from "./db.js";
import { fail } from "./errors.js";

export const variantInput = z.object({
  sku: z.string().min(1).max(64), title: z.string().min(1).max(200),
  options: z.record(z.string(), z.string()).default({}),
  price: z.number().int().min(0).max(1_000_000_000), stock: z.number().int().min(0).max(1_000_000).default(0),
}).strict();
export const productInput = z.object({
  title: z.string().min(1).max(200), slug: z.string().regex(/^[a-z0-9-]+$/).max(200),
  description: z.string().max(20_000).default(""), category: z.string().max(100).nullable().default(null),
  images: z.array(z.url({ protocol: /^https?$/ })).max(20).default([]),
  status: z.enum(["draft", "active", "archived"]).default("draft"),
  variants: z.array(variantInput).min(1).max(100),
}).strict();
export const productPatch = productInput.omit({ variants: true }).partial();
export const listQuery = z.object({
  category: z.string().optional(), search: z.string().max(100).optional(),
  sort: z.enum(["newest", "title", "price_asc", "price_desc"]).default("newest"),
  limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0),
});

const SELECT = `SELECT p.id, p.title, p.slug, p.description, p.category, p.images, p.status,
  COALESCE((SELECT json_agg(json_build_object('id',v.id,'sku',v.sku,'title',v.title,'options',v.options,'price',v.price,
    'available',v.on_hand - v.reserved) ORDER BY v.sku) FROM variants v WHERE v.store_id=p.store_id AND v.product_id=p.id),'[]') AS variants
  FROM products p`;

export async function listProducts(q: Q, storeId: string, f: z.infer<typeof listQuery>, includeHidden = false) {
  const params: unknown[] = [storeId];
  let where = " WHERE p.store_id=$1";
  if (!includeHidden) where += " AND p.status='active'";
  if (f.category) where += ` AND p.category=$${params.push(f.category)}`;
  if (f.search) where += ` AND p.title ILIKE $${params.push(`%${f.search.replace(/[\\%_]/g, "\\$&")}%`)}`;
  const total = (await one(q, `SELECT count(*)::int AS n FROM products p${where}`, params)).n as number;
  const price = "(SELECT min(price) FROM variants v WHERE v.product_id=p.id)";
  const order = { newest: "p.created_at DESC", title: "p.title", price_asc: `${price} ASC`, price_desc: `${price} DESC` }[f.sort];
  const items = await many(q, `${SELECT}${where} ORDER BY ${order}, p.id LIMIT $${params.push(f.limit)} OFFSET $${params.push(f.offset)}`, params);
  return { items, total, limit: f.limit, offset: f.offset };
}

export async function getProduct(q: Q, storeId: string, id: string, includeHidden = false) {
  const row = await one(q, `${SELECT} WHERE p.store_id=$1 AND (p.id=$2 OR p.slug=$2)`, [storeId, id]);
  if (!row || (!includeHidden && row.status !== "active")) fail("PRODUCT_NOT_FOUND", "Product not found");
  return row;
}

export async function createProduct(pool: Pool, storeId: string, p: z.infer<typeof productInput>) {
  const id = newId("prod");
  await tx(pool, async (c) => {
    await c.query("INSERT INTO products (id,store_id,title,slug,description,category,images,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, storeId, p.title, p.slug, p.description, p.category, JSON.stringify(p.images), p.status]);
    for (const v of p.variants) {
      const vid = newId("var");
      await c.query("INSERT INTO variants (id,store_id,product_id,sku,title,options,price,on_hand) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        [vid, storeId, id, v.sku, v.title, v.options, v.price, v.stock]);
      await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason) VALUES ($1,$2,$3,'initial')", [storeId, vid, v.stock]);
    }
  });
  return getProduct(pool, storeId, id, true);
}

export async function updateProduct(pool: Pool, storeId: string, id: string, patch: z.infer<typeof productPatch>, sent: string[]) {
  // Only fields the caller actually sent are written; schema defaults must not overwrite data.
  const entries = sent.filter((k) => k in patch).map((k) => [k, (patch as any)[k]] as const);
  if (entries.length) {
    const sets = entries.map(([k], i) => `${k}=$${i + 3}`).join(",");
    const values = entries.map(([k, v]) => (k === "images" ? JSON.stringify(v) : v));
    const res = await pool.query(`UPDATE products SET ${sets}, updated_at=now() WHERE store_id=$1 AND id=$2`, [storeId, id, ...values]);
    if (!res.rowCount) fail("PRODUCT_NOT_FOUND", "Product not found");
  }
  return getProduct(pool, storeId, id, true);
}

export async function adjustStock(pool: Pool, storeId: string, variantId: string, delta: number, reason: string) {
  return tx(pool, async (c) => {
    const row = await one(c, "UPDATE variants SET on_hand=on_hand+$3 WHERE store_id=$1 AND id=$2 AND on_hand+$3 >= reserved RETURNING on_hand, reserved", [storeId, variantId, delta]);
    if (!row) fail("INSUFFICIENT_STOCK", "Adjustment would drop stock below reservations, or variant does not exist");
    await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason) VALUES ($1,$2,$3,$4)", [storeId, variantId, delta, reason]);
    return { variantId, onHand: row.on_hand, reserved: row.reserved };
  });
}
