import { z } from "zod";
import { audit, many, newId, one, type Pool, type Q, tx } from "./db.js";
import { fail } from "./errors.js";
import { emit } from "./events.js";

const price = z.number().int().min(0).max(1_000_000_000);
export const variantInput = z
  .object({
    sku: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    options: z.record(z.string(), z.string()).default({}),
    price,
    compareAtPrice: price.nullable().default(null),
    weightGrams: z.number().int().min(0).max(1_000_000).default(0),
    stock: z.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();
/** Stock is changed only through inventory adjustments, so every change leaves a transaction record. */
export const variantPatch = z
  .object({
    sku: z.string().min(1).max(64),
    title: z.string().min(1).max(200),
    options: z.record(z.string(), z.string()),
    price,
    compareAtPrice: price.nullable(),
    weightGrams: z.number().int().min(0).max(1_000_000),
    active: z.boolean(),
  })
  .partial()
  .strict();
const tag = z.string().regex(/^[a-z0-9-]{1,50}$/, "Tags use lowercase letters, digits and dashes");
export const productInput = z
  .object({
    title: z.string().min(1).max(200),
    slug: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(200),
    description: z.string().max(20_000).default(""),
    category: z.string().max(100).nullable().default(null),
    tags: z.array(tag).max(50).default([]),
    attributes: z.record(z.string().max(100), z.string().max(500)).default({}),
    images: z
      .array(z.url({ protocol: /^https?$/ }))
      .max(20)
      .default([]),
    status: z.enum(["draft", "active", "archived"]).default("draft"),
    variants: z.array(variantInput).min(1).max(100),
  })
  .strict();
export const productPatch = productInput.omit({ variants: true }).partial();
export const listQuery = z.object({
  category: z.string().optional(),
  tag: z.string().optional(),
  search: z.string().max(100).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  inStock: z.enum(["true", "false"]).optional(),
  status: z.enum(["draft", "active", "archived"]).optional(),
  sort: z.enum(["newest", "title", "price_asc", "price_desc"]).default("newest"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const select = (admin: boolean) => `SELECT p.id, p.title, p.slug, p.description, p.category, p.tags, p.attributes, p.images, p.status,
  p.created_at AS "createdAt",
  COALESCE((SELECT json_agg(json_build_object('id',v.id,'sku',v.sku,'title',v.title,'options',v.options,'price',v.price,
    'compareAtPrice',v.compare_at_price,'weightGrams',v.weight_grams,'available',v.on_hand - v.reserved
    ${admin ? ",'active',v.active,'onHand',v.on_hand,'reserved',v.reserved" : ""}) ORDER BY v.position, v.id)
    FROM variants v WHERE v.store_id=p.store_id AND v.product_id=p.id ${admin ? "" : "AND v.active"}),'[]') AS variants
  FROM products p`;

export async function listProducts(q: Q, storeId: string, f: z.infer<typeof listQuery>, admin = false) {
  const params: unknown[] = [storeId];
  let where = " WHERE p.store_id=$1";
  if (!admin) where += " AND p.status='active'";
  else if (f.status) where += ` AND p.status=$${params.push(f.status)}`;
  if (f.category) where += ` AND p.category=$${params.push(f.category)}`;
  if (f.tag) where += ` AND p.tags @> ARRAY[$${params.push(f.tag)}]::text[]`;
  // Every word must appear somewhere in the title, description, tags or category.
  for (const word of (f.search ?? "").split(/\s+/).filter(Boolean).slice(0, 8)) {
    const n = params.push(`%${word.replace(/[\\%_]/g, "\\$&")}%`);
    where += ` AND (p.title ILIKE $${n} OR p.description ILIKE $${n} OR p.category ILIKE $${n} OR array_to_string(p.tags,' ') ILIKE $${n})`;
  }
  const variantFilters: string[] = [];
  if (f.minPrice !== undefined) variantFilters.push(`v.price >= $${params.push(f.minPrice)}`);
  if (f.maxPrice !== undefined) variantFilters.push(`v.price <= $${params.push(f.maxPrice)}`);
  if (f.inStock === "true") variantFilters.push("v.on_hand > v.reserved");
  // All conditions must hold for the same variant: "in stock under 50" means one variant that is both.
  if (variantFilters.length)
    where += ` AND EXISTS (SELECT 1 FROM variants v WHERE v.product_id=p.id AND v.active AND ${variantFilters.join(" AND ")})`;
  const total = (await one(q, `SELECT count(*)::int AS n FROM products p${where}`, params)).n as number;
  const min = "(SELECT min(price) FROM variants v WHERE v.product_id=p.id AND v.active)";
  const order = { newest: "p.created_at DESC", title: "p.title", price_asc: `${min} ASC NULLS LAST`, price_desc: `${min} DESC NULLS LAST` }[
    f.sort
  ];
  const items = await many(
    q,
    `${select(admin)}${where} ORDER BY ${order}, p.id LIMIT $${params.push(f.limit)} OFFSET $${params.push(f.offset)}`,
    params,
  );
  return { items, total, limit: f.limit, offset: f.offset };
}

export async function getProduct(q: Q, storeId: string, id: string, admin = false) {
  const row = await one(q, `${select(admin)} WHERE p.store_id=$1 AND (p.id=$2 OR p.slug=$2)`, [storeId, id]);
  if (!row || (!admin && row.status !== "active")) fail("PRODUCT_NOT_FOUND", "Product not found");
  return row;
}
export async function categories(q: Q, storeId: string) {
  return many(
    q,
    "SELECT category AS name, count(*)::int AS products FROM products WHERE store_id=$1 AND status='active' AND category IS NOT NULL GROUP BY 1 ORDER BY 1",
    [storeId],
  );
}

async function insertVariant(q: Q, storeId: string, productId: string, v: z.infer<typeof variantInput>, position: number) {
  const id = newId("var");
  await q.query(
    `INSERT INTO variants (id,store_id,product_id,sku,title,options,price,compare_at_price,weight_grams,on_hand,position)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [id, storeId, productId, v.sku, v.title, v.options, v.price, v.compareAtPrice, v.weightGrams, v.stock, position],
  );
  await q.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason) VALUES ($1,$2,$3,'initial')", [
    storeId,
    id,
    v.stock,
  ]);
}

export async function createProduct(pool: Pool, storeId: string, p: z.infer<typeof productInput>, actor = "system") {
  const id = newId("prod");
  return tx(pool, async (c) => {
    await c.query(
      "INSERT INTO products (id,store_id,title,slug,description,category,images,status,tags,attributes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [id, storeId, p.title, p.slug, p.description, p.category, JSON.stringify(p.images), p.status, p.tags, p.attributes],
    );
    for (const [i, v] of p.variants.entries()) await insertVariant(c, storeId, id, v, i);
    const product = await getProduct(c, storeId, id, true);
    await emit(c, storeId, "product.created", { product });
    await audit(c, storeId, actor, "product.created", id);
    return product;
  });
}

async function changed(c: Q, storeId: string, productId: string, actor: string, data: object) {
  await c.query("UPDATE products SET updated_at=now() WHERE store_id=$1 AND id=$2", [storeId, productId]);
  const product = await getProduct(c, storeId, productId, true);
  await emit(c, storeId, "product.updated", { product });
  await audit(c, storeId, actor, "product.updated", productId, data);
  return product;
}
async function requireProduct(c: Q, storeId: string, id: string) {
  if (!(await one(c, "SELECT 1 FROM products WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])))
    fail("PRODUCT_NOT_FOUND", "Product not found");
}

export async function updateProduct(
  pool: Pool,
  storeId: string,
  id: string,
  patch: z.infer<typeof productPatch>,
  sent: string[],
  actor = "system",
) {
  // Only fields the caller actually sent are written; schema defaults must not overwrite data.
  const entries = sent.filter((k) => k in productPatch.shape).map((k) => [k, patch[k as keyof typeof patch]] as const);
  return tx(pool, async (c) => {
    await requireProduct(c, storeId, id);
    if (!entries.length) return getProduct(c, storeId, id, true);
    const sets = entries.map(([k], i) => `${k}=$${i + 3}`).join(",");
    await c.query(`UPDATE products SET ${sets} WHERE store_id=$1 AND id=$2`, [
      storeId,
      id,
      ...entries.map(([k, v]) => (k === "images" ? JSON.stringify(v) : v)),
    ]);
    return changed(c, storeId, id, actor, { fields: entries.map(([k]) => k) });
  });
}

export async function addVariant(pool: Pool, storeId: string, productId: string, v: z.infer<typeof variantInput>, actor = "system") {
  return tx(pool, async (c) => {
    await requireProduct(c, storeId, productId);
    const { n } = await one(c, "SELECT count(*)::int AS n FROM variants WHERE store_id=$1 AND product_id=$2", [storeId, productId]);
    if (n >= 100) fail("VALIDATION_ERROR", "A product can have at most 100 variants");
    await insertVariant(c, storeId, productId, v, n);
    return changed(c, storeId, productId, actor, { variantAdded: v.sku });
  });
}
const COLUMN = {
  sku: "sku",
  title: "title",
  options: "options",
  price: "price",
  compareAtPrice: "compare_at_price",
  weightGrams: "weight_grams",
  active: "active",
} as const;
export async function updateVariant(pool: Pool, storeId: string, variantId: string, patch: z.infer<typeof variantPatch>, actor = "system") {
  const entries = Object.entries(patch) as [keyof typeof COLUMN, unknown][];
  return tx(pool, async (c) => {
    const row = await one(c, "SELECT product_id FROM variants WHERE store_id=$1 AND id=$2", [storeId, variantId]);
    if (!row) fail("INVALID_PRODUCT_VARIANT", "Variant not found");
    await requireProduct(c, storeId, row.product_id);
    if (!entries.length) return getProduct(c, storeId, row.product_id, true);
    await c.query(`UPDATE variants SET ${entries.map(([k], i) => `${COLUMN[k]}=$${i + 3}`).join(",")} WHERE store_id=$1 AND id=$2`, [
      storeId,
      variantId,
      ...entries.map(([, v]) => v),
    ]);
    return changed(c, storeId, row.product_id, actor, { variantId, ...patch });
  });
}

/** Records the movement and emits inventory.updated. The caller has already changed the variant row in this transaction. */
export async function recordStock(
  c: Q,
  storeId: string,
  variantId: string,
  delta: number,
  reason: string,
  reference: string | null = null,
) {
  await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,reference) VALUES ($1,$2,$3,$4,$5)", [
    storeId,
    variantId,
    delta,
    reason,
    reference,
  ]);
  const v = await one(
    c,
    `SELECT id AS "variantId", product_id AS "productId", sku, on_hand AS "onHand", reserved, on_hand - reserved AS available FROM variants WHERE store_id=$1 AND id=$2`,
    [storeId, variantId],
  );
  await emit(c, storeId, "inventory.updated", { ...v, delta, reason, reference });
  return v;
}
export async function adjustStock(pool: Pool, storeId: string, variantId: string, delta: number, reason: string, actor = "system") {
  return tx(pool, async (c) => {
    const row = await one(c, "UPDATE variants SET on_hand=on_hand+$3 WHERE store_id=$1 AND id=$2 AND on_hand+$3 >= reserved RETURNING id", [
      storeId,
      variantId,
      delta,
    ]);
    if (!row) fail("INSUFFICIENT_STOCK", "Adjustment would drop stock below reservations, or variant does not exist");
    await audit(c, storeId, actor, "inventory.adjusted", variantId, { delta, reason });
    return recordStock(c, storeId, variantId, delta, reason);
  });
}
