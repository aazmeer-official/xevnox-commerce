import { z } from "zod";
import { AVAILABLE } from "./cart.js";
import { audit, many, newId, one, type Pool, type Q, tx } from "./db.js";
import { fail } from "./errors.js";
import { emit } from "./events.js";
import { openStock } from "./inventory.js";
import { assertRoom } from "./platform.js";

const price = z.number().int().min(0).max(1_000_000_000);
const size = z.number().int().min(1).max(100_000).nullable();
const slug = z
  .string()
  .regex(/^[a-z0-9-]+$/)
  .max(200);
const variantFields = {
  sku: z.string().min(1).max(64),
  title: z.string().min(1).max(200),
  options: z.record(z.string(), z.string()),
  price,
  compareAtPrice: price.nullable(),
  weightGrams: z.number().int().min(0).max(1_000_000),
  barcode: z.string().trim().min(1).max(64).nullable(),
  lengthMm: size,
  widthMm: size,
  heightMm: size,
};
export const variantInput = z
  .object({
    ...variantFields,
    options: variantFields.options.default({}),
    compareAtPrice: price.nullable().default(null),
    weightGrams: variantFields.weightGrams.default(0),
    barcode: variantFields.barcode.default(null),
    lengthMm: size.default(null),
    widthMm: size.default(null),
    heightMm: size.default(null),
    stock: z.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();
/** Stock is changed only through inventory adjustments, so every change leaves a transaction record. */
export const variantPatch = z
  .object({ ...variantFields, active: z.boolean() })
  .partial()
  .strict();
const tag = z.string().regex(/^[a-z0-9-]{1,50}$/, "Tags use lowercase letters, digits and dashes");
const status = z.enum(["draft", "active", "archived"]);
export const productInput = z
  .object({
    title: z.string().min(1).max(200),
    slug,
    description: z.string().max(20_000).default(""),
    /** physical goods have stock and are shipped. digital products are files. A gift_card variant is worth its price. */
    kind: z.enum(["physical", "digital", "gift_card"]).default("physical"),
    category: z.string().max(100).nullable().default(null),
    tags: z.array(tag).max(50).default([]),
    attributes: z.record(z.string().max(100), z.string().max(500)).default({}),
    images: z
      .array(z.url({ protocol: /^https?$/ }))
      .max(20)
      .default([]),
    featured: z.boolean().default(false),
    seoTitle: z.string().max(200).nullable().default(null),
    seoDescription: z.string().max(500).nullable().default(null),
    taxClass: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .default("standard"),
    /** For your own use. Shown to staff and in webhooks, never to shoppers. */
    metadata: z.record(z.string().max(100), z.string().max(1000)).default({}),
    status: status.default("draft"),
    variants: z.array(variantInput).min(1).max(100),
  })
  .strict();
export const productPatch = productInput.omit({ variants: true, kind: true }).partial();
export const listQuery = z.object({
  category: z.string().optional(),
  collection: z.string().optional(),
  tag: z.string().optional(),
  search: z.string().max(100).optional(),
  kind: z.enum(["physical", "digital", "gift_card"]).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  inStock: z.enum(["true", "false"]).optional(),
  featured: z.enum(["true", "false"]).optional(),
  status: status.optional(),
  /** Inside a collection the default is the order chosen by the store. */
  sort: z.enum(["newest", "title", "price_asc", "price_desc", "rating", "manual"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const RATING = `(SELECT json_build_object('average', round(avg(r.rating),1)::float8, 'count', count(*)::int) FROM reviews r WHERE r.product_id=p.id AND r.status='approved')`;
const select = (
  admin: boolean,
) => `SELECT p.id, p.title, p.slug, p.description, p.kind, p.category, p.tags, p.attributes, p.images, p.featured, p.seo_title AS "seoTitle", p.seo_description AS "seoDescription", p.status,
  p.created_at AS "createdAt", ${RATING} AS rating, ${admin ? `p.tax_class AS "taxClass", p.metadata,` : ""}
  COALESCE((SELECT json_agg(json_build_object('id',v.id,'sku',v.sku,'title',v.title,'options',v.options,'price',v.price,'compareAtPrice',v.compare_at_price,'weightGrams',v.weight_grams,'barcode',v.barcode,
    'available',${AVAILABLE} ${
      admin
        ? `,'active',v.active,'onHand',v.on_hand,'reserved',v.reserved,'lengthMm',v.length_mm,'widthMm',v.width_mm,'heightMm',v.height_mm,
    'files',(SELECT COALESCE(json_agg(json_build_object('id',f.id,'filename',f.filename,'size',f.size) ORDER BY f.filename),'[]') FROM digital_files f WHERE f.variant_id=v.id)`
        : ""
    }) ORDER BY v.position, v.id)
    FROM variants v WHERE v.store_id=p.store_id AND v.product_id=p.id ${admin ? "" : "AND v.active"}),'[]') AS variants FROM products p`;

/** For an outside search service. It returns product ids, best match first; filters and visibility are still applied here. */
export interface SearchProvider {
  readonly name: string;
  search(request: { storeId: string; query: string }): Promise<string[]>;
}

export async function listProducts(q: Q, storeId: string, f: z.infer<typeof listQuery>, admin = false, found?: string[]) {
  const params: unknown[] = [storeId];
  let where = " WHERE p.store_id=$1";
  if (!admin) where += " AND p.status='active'";
  else if (f.status) where += ` AND p.status=$${params.push(f.status)}`;
  if (f.category) {
    // Asked separately, so that PostgreSQL knows the names when it plans. Inside one statement it guesses a thousand of them and reads every product.
    const { names } = (await one(q, "SELECT ARRAY(SELECT category_tree($1,$2)) AS names", [storeId, f.category]))!;
    where += ` AND p.category = ANY($${params.push(names)}::text[])`;
  }
  if (f.kind) where += ` AND p.kind=$${params.push(f.kind)}`;
  if (f.featured) where += ` AND p.featured=${f.featured === "true"}`;
  if (f.tag) where += ` AND p.tags @> ARRAY[$${params.push(f.tag)}]::text[]`;
  const collection = f.collection ? params.push(f.collection) : 0;
  const inCollection = `FROM collection_products cp JOIN collections co ON co.id=cp.collection_id WHERE cp.product_id=p.id AND co.store_id=p.store_id AND (co.slug=$${collection} OR co.id=$${collection}) ${admin ? "" : "AND co.active"}`;
  if (collection) where += ` AND EXISTS (SELECT 1 ${inCollection})`;
  const ranked = found ? params.push(found) : 0;
  if (ranked) where += ` AND p.id = ANY($${ranked})`;
  // Every word must appear somewhere in the title, description, tags, category, a SKU or a barcode. The database keeps them together in search_text.
  else
    for (const word of (f.search ?? "").split(/\s+/).filter(Boolean).slice(0, 8))
      where += ` AND p.search_text LIKE lower($${params.push(`%${word.replace(/[\\%_]/g, "\\$&")}%`)})`;
  const variantFilters: string[] = [];
  if (f.minPrice !== undefined) variantFilters.push(`v.price >= $${params.push(f.minPrice)}`);
  if (f.maxPrice !== undefined) variantFilters.push(`v.price <= $${params.push(f.maxPrice)}`);
  if (f.inStock === "true") variantFilters.push(`${AVAILABLE} > 0`);
  // All conditions must hold for the same variant: "in stock under 50" means one variant that is both.
  if (variantFilters.length)
    where += ` AND EXISTS (SELECT 1 FROM variants v WHERE v.product_id=p.id AND v.active AND ${variantFilters.join(" AND ")})`;
  const min = "(SELECT min(price) FROM variants v WHERE v.product_id=p.id AND v.active)";
  const sort = f.sort ?? (ranked ? "found" : collection ? "manual" : "newest");
  const order = {
    newest: "p.created_at DESC",
    title: "p.title",
    price_asc: `${min} ASC NULLS LAST`,
    price_desc: `${min} DESC NULLS LAST`,
    found: `array_position($${ranked}::text[], p.id)`,
    rating: "(SELECT avg(rating) FROM reviews r WHERE r.product_id=p.id AND r.status='approved') DESC NULLS LAST",
    manual: collection ? `(SELECT min(cp.position) ${inCollection})` : "p.created_at DESC",
  }[sort];
  // First only the ids of this page, then everything about those few products. Sorting thousands of complete products would be slow.
  const page = await one<{ total: number; ids: string[] }>(
    q,
    `SELECT (SELECT count(*)::int FROM products p${where}) AS total, ARRAY(SELECT p.id FROM products p${where} ORDER BY ${order}, p.id LIMIT $${params.push(f.limit)} OFFSET $${params.push(f.offset)}) AS ids`,
    params,
  );
  return { items: await productsById(q, storeId, page!.ids, admin), total: page!.total, limit: f.limit, offset: f.offset };
}
/** In the order of the ids. */
async function productsById(q: Q, storeId: string, ids: string[], admin = false) {
  if (!ids.length) return [];
  return many(q, `${select(admin)} WHERE p.store_id=$1 AND p.id = ANY($2) ORDER BY array_position($2::text[], p.id)`, [storeId, ids]);
}

export async function getProduct(q: Q, storeId: string, id: string, admin = false) {
  const row = await one(q, `${select(admin)} WHERE p.store_id=$1 AND (p.id=$2 OR p.slug=$2)`, [storeId, id]);
  if (!row || (!admin && row.status !== "active")) fail("PRODUCT_NOT_FOUND", "Product not found");
  return row;
}
/** Other products that share the most with this one: collections first, then the category, then tags. */
export async function relatedProducts(q: Q, storeId: string, id: string, limit: number) {
  const me = await getProduct(q, storeId, id);
  // Points are worked out only for products that have something in common at all.
  const found = await many(
    q,
    `WITH together AS (SELECT b.product_id AS id, count(*) AS n FROM collection_products a JOIN collection_products b ON b.collection_id=a.collection_id WHERE a.product_id=$2 GROUP BY 1)
    SELECT p.id FROM products p LEFT JOIN together t ON t.id=p.id WHERE p.store_id=$1 AND p.status='active' AND p.id<>$2 AND (p.category=$3 OR p.tags && $4::text[] OR p.id IN (SELECT id FROM together))
    ORDER BY 3 * COALESCE(t.n,0) + CASE WHEN p.category=$3 THEN 2 ELSE 0 END + cardinality(ARRAY(SELECT unnest(p.tags) INTERSECT SELECT unnest($4::text[]))) DESC, p.created_at DESC, p.id LIMIT $5`,
    [storeId, me.id, me.category, me.tags, limit],
  );
  return productsById(
    q,
    storeId,
    found.map((r) => r.id),
  );
}
/**
 * products counts those directly in the category, totalProducts also those below it. Shoppers see only categories in which there is something to buy.
 */
export async function categories(q: Q, storeId: string, admin = false) {
  const all = await many<{ id: string; name: string; parentId: string | null; products: number; totalProducts: number }>(
    q,
    `WITH own AS (SELECT category, count(*)::int AS n FROM products WHERE store_id=$1 AND category IS NOT NULL ${admin ? "" : "AND status='active'"} GROUP BY 1)
    SELECT c.id, c.name, c.parent_id AS "parentId", c.description, c.image, c.position, COALESCE(own.n,0) AS products, 0 AS "totalProducts"
    FROM categories c LEFT JOIN own ON own.category=c.name WHERE c.store_id=$1 ORDER BY c.position, c.name`,
    [storeId],
  );
  const byId = new Map(all.map((c) => [c.id, c]));
  for (const c of all) for (let up: typeof c | undefined = c; up; up = byId.get(up.parentId ?? "")) up.totalProducts += c.products;
  return admin ? all : all.filter((c) => c.totalProducts > 0);
}
export const categoryInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    parentId: z.string().nullable().default(null),
    description: z.string().max(5000).default(""),
    image: z
      .url({ protocol: /^https?$/ })
      .nullable()
      .default(null),
    position: z.number().int().min(0).max(100_000).default(0),
  })
  .strict();
export const categoryPatch = z
  .object({
    name: categoryInput.shape.name,
    parentId: z.string().nullable(),
    description: z.string().max(5000),
    image: z.url({ protocol: /^https?$/ }).nullable(),
    position: z.number().int().min(0).max(100_000),
  })
  .partial()
  .strict();
const CATEGORY_DEPTH = 5;
/** Two people who move categories at the same moment could otherwise build a circle together. */
const lockCategories = (c: Q, storeId: string) => c.query("SELECT 1 FROM stores WHERE id=$1 FOR NO KEY UPDATE", [storeId]);
/** The tree after the change: no circles, and not deeper than a menu can show. */
async function assertTree(c: Q, storeId: string) {
  const all = await many<{ id: string; parentId: string | null }>(
    c,
    `SELECT id, parent_id AS "parentId" FROM categories WHERE store_id=$1`,
    [storeId],
  );
  const parent = new Map(all.map((x) => [x.id, x.parentId]));
  for (const { id } of all) {
    let depth = 0;
    for (let at: string | null | undefined = id; at; at = parent.get(at))
      if (++depth > CATEGORY_DEPTH)
        fail("VALIDATION_ERROR", `A category cannot be below itself, and there are at most ${CATEGORY_DEPTH} levels`);
  }
}
async function assertParent(c: Q, storeId: string, parentId: string | null | undefined) {
  if (parentId && !(await one(c, "SELECT 1 FROM categories WHERE store_id=$1 AND id=$2", [storeId, parentId])))
    fail("NOT_FOUND", "The category above does not exist");
}
export async function createCategory(pool: Pool, storeId: string, b: z.infer<typeof categoryInput>, actor: string) {
  const id = newId("cat");
  await tx(pool, async (c) => {
    await lockCategories(c, storeId);
    await assertParent(c, storeId, b.parentId);
    await c.query("INSERT INTO categories (id,store_id,name,parent_id,description,image,position) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
      id,
      storeId,
      b.name,
      b.parentId,
      b.description,
      b.image,
      b.position,
    ]);
    await assertTree(c, storeId);
    await audit(c, storeId, actor, "category.created", id, { name: b.name });
  });
  return { id };
}
const CATEGORY_COLUMN = { name: "name", parentId: "parent_id", description: "description", image: "image", position: "position" } as const;
/** A new name is carried over to the products and discounts of the category by the database. */
export async function updateCategory(pool: Pool, storeId: string, id: string, patch: z.infer<typeof categoryPatch>, actor: string) {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof typeof CATEGORY_COLUMN, unknown][];
  await tx(pool, async (c) => {
    await lockCategories(c, storeId);
    const before = await one(c, "SELECT name FROM categories WHERE store_id=$1 AND id=$2", [storeId, id]);
    if (!before) fail("NOT_FOUND", "Category not found");
    await assertParent(c, storeId, patch.parentId);
    if (patch.parentId === id) fail("VALIDATION_ERROR", "A category cannot be below itself");
    if (!entries.length) return;
    await c.query(
      `UPDATE categories SET ${entries.map(([k], i) => `${CATEGORY_COLUMN[k]}=$${i + 3}`).join(",")} WHERE store_id=$1 AND id=$2`,
      [storeId, id, ...entries.map(([, v]) => v)],
    );
    if (patch.parentId) await assertTree(c, storeId);
    await audit(c, storeId, actor, "category.updated", id, { ...patch, before: before.name });
  });
}
export async function deleteCategory(pool: Pool, storeId: string, id: string, actor: string) {
  await tx(pool, async (c) => {
    await lockCategories(c, storeId);
    const row = await one(c, "SELECT name FROM categories WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id]);
    if (!row) fail("NOT_FOUND", "Category not found");
    const used = (await one(
      c,
      `SELECT (SELECT count(*)::int FROM products WHERE store_id=$1 AND category=$2) AS products, (SELECT count(*)::int FROM coupons WHERE store_id=$1 AND category=$2) AS discounts,
      (SELECT count(*)::int FROM categories WHERE store_id=$1 AND parent_id=$3) AS categories`,
      [storeId, row.name, id],
    ))!;
    if (used.products || used.discounts || used.categories)
      fail("CONFLICT", "This category is still used. Move its products, discounts and the categories below it first", used);
    await c.query("DELETE FROM categories WHERE store_id=$1 AND id=$2", [storeId, id]);
    await audit(c, storeId, actor, "category.deleted", id, { name: row.name });
  });
}

async function insertVariant(c: Q, storeId: string, productId: string, kind: string, v: z.infer<typeof variantInput>, position: number) {
  const id = newId("var");
  await c.query(
    `INSERT INTO variants (id,store_id,product_id,sku,title,options,price,compare_at_price,weight_grams,barcode,length_mm,width_mm,height_mm,position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      id,
      storeId,
      productId,
      v.sku,
      v.title,
      v.options,
      v.price,
      v.compareAtPrice,
      v.weightGrams,
      v.barcode,
      v.lengthMm,
      v.widthMm,
      v.heightMm,
      position,
    ],
  );
  if (kind === "gift_card" && v.price < 1) fail("VALIDATION_ERROR", "A gift card needs a price: that is what it is worth");
  if (kind === "physical") await openStock(c, storeId, id, v.stock);
}
export async function createProduct(pool: Pool, storeId: string, p: z.infer<typeof productInput>, actor = "system") {
  const id = newId("prod");
  return tx(pool, async (c) => {
    await assertRoom(c, storeId, "products");
    await c.query(
      `INSERT INTO products (id,store_id,title,slug,description,kind,category,images,status,tags,attributes,featured,seo_title,seo_description,tax_class,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        id,
        storeId,
        p.title,
        p.slug,
        p.description,
        p.kind,
        p.category,
        JSON.stringify(p.images),
        p.status,
        p.tags,
        p.attributes,
        p.featured,
        p.seoTitle,
        p.seoDescription,
        p.taxClass,
        p.metadata,
      ],
    );
    for (const [i, v] of p.variants.entries()) await insertVariant(c, storeId, id, p.kind, v, i);
    const product = await getProduct(c, storeId, id, true);
    await emit(c, storeId, "product.created", { product });
    await audit(c, storeId, actor, "product.created", id, { title: p.title });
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
async function requireProduct(c: Q, storeId: string, id: string): Promise<{ kind: string }> {
  return (
    (await one(c, "SELECT kind FROM products WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])) ??
    fail("PRODUCT_NOT_FOUND", "Product not found")
  );
}
const PRODUCT_COLUMN: Record<string, string> = {
  title: "title",
  slug: "slug",
  description: "description",
  category: "category",
  tags: "tags",
  attributes: "attributes",
  images: "images",
  featured: "featured",
  seoTitle: "seo_title",
  seoDescription: "seo_description",
  taxClass: "tax_class",
  metadata: "metadata",
  status: "status",
};
export async function updateProduct(
  pool: Pool,
  storeId: string,
  id: string,
  patch: z.infer<typeof productPatch>,
  sent: string[],
  actor = "system",
) {
  // Only fields the caller actually sent are written; schema defaults must not overwrite data.
  const entries = sent
    .filter((k) => k in productPatch.shape && k in PRODUCT_COLUMN)
    .map((k) => [k, patch[k as keyof typeof patch]] as const);
  return tx(pool, async (c) => {
    await requireProduct(c, storeId, id);
    if (!entries.length) return getProduct(c, storeId, id, true);
    // Archived products do not count for the plan, so bringing one back is like adding one.
    if (patch.status && patch.status !== "archived" && (await one(c, "SELECT 1 FROM products WHERE id=$1 AND status='archived'", [id])))
      await assertRoom(c, storeId, "products");
    await c.query(
      `UPDATE products SET ${entries.map(([k], i) => `${PRODUCT_COLUMN[k]}=$${i + 3}`).join(",")} WHERE store_id=$1 AND id=$2`,
      [storeId, id, ...entries.map(([k, v]) => (k === "images" ? JSON.stringify(v) : v))],
    );
    return changed(c, storeId, id, actor, { fields: entries.map(([k]) => k) });
  });
}
/** Only for products nobody has bought. Everything else is archived, because orders and reports still need it. */
export async function deleteProduct(pool: Pool, storeId: string, id: string, actor = "system") {
  await tx(pool, async (c) => {
    await requireProduct(c, storeId, id);
    const ids = (await many(c, "SELECT id FROM variants WHERE store_id=$1 AND product_id=$2 ORDER BY id FOR UPDATE", [storeId, id])).map(
      (v) => v.id as string,
    );
    const used = await one(
      c,
      `SELECT 1 FROM order_items WHERE store_id=$1 AND (product_id=$2 OR variant_id = ANY($3)) UNION ALL
      SELECT 1 FROM checkouts k, jsonb_array_elements(k.lines) l WHERE k.store_id=$1 AND k.status IN ('pending','awaiting_payment') AND l->>'variantId' = ANY($3) LIMIT 1`,
      [storeId, id, ids],
    );
    if (used) fail("CONFLICT", "This product has been ordered. Archive it instead, so that past orders stay complete.");
    await c.query("DELETE FROM inventory_transactions WHERE store_id=$1 AND variant_id = ANY($2)", [storeId, ids]);
    await c.query("DELETE FROM products WHERE store_id=$1 AND id=$2", [storeId, id]);
    await audit(c, storeId, actor, "product.deleted", id);
    await emit(c, storeId, "product.deleted", { productId: id });
  });
}

export async function addVariant(pool: Pool, storeId: string, productId: string, v: z.infer<typeof variantInput>, actor = "system") {
  return tx(pool, async (c) => {
    const { kind } = await requireProduct(c, storeId, productId);
    const { n } = await one(c, "SELECT count(*)::int AS n FROM variants WHERE store_id=$1 AND product_id=$2", [storeId, productId]);
    if (n >= 100) fail("VALIDATION_ERROR", "A product can have at most 100 variants");
    await insertVariant(c, storeId, productId, kind, v, n);
    return changed(c, storeId, productId, actor, { variantAdded: v.sku });
  });
}
const VARIANT_COLUMN = {
  sku: "sku",
  title: "title",
  options: "options",
  price: "price",
  compareAtPrice: "compare_at_price",
  weightGrams: "weight_grams",
  barcode: "barcode",
  lengthMm: "length_mm",
  widthMm: "width_mm",
  heightMm: "height_mm",
  active: "active",
} as const;
export async function updateVariant(pool: Pool, storeId: string, variantId: string, patch: z.infer<typeof variantPatch>, actor = "system") {
  const entries = Object.entries(patch) as [keyof typeof VARIANT_COLUMN, unknown][];
  return tx(pool, async (c) => {
    const row = await one(c, "SELECT product_id FROM variants WHERE store_id=$1 AND id=$2", [storeId, variantId]);
    if (!row) fail("INVALID_PRODUCT_VARIANT", "Variant not found");
    await requireProduct(c, storeId, row.product_id);
    if (!entries.length) return getProduct(c, storeId, row.product_id, true);
    await c.query(
      `UPDATE variants SET ${entries.map(([k], i) => `${VARIANT_COLUMN[k]}=$${i + 3}`).join(",")} WHERE store_id=$1 AND id=$2`,
      [storeId, variantId, ...entries.map(([, v]) => v)],
    );
    return changed(c, storeId, row.product_id, actor, { variantId, ...patch });
  });
}

// ---- Collections ----
export const collectionInput = z
  .object({
    title: z.string().min(1).max(200),
    slug,
    description: z.string().max(5000).default(""),
    image: z
      .url({ protocol: /^https?$/ })
      .nullable()
      .default(null),
    active: z.boolean().default(true),
    position: z.number().int().min(0).max(100_000).default(0),
  })
  .strict();
export const collectionPatch = collectionInput.partial();
export const listCollections = (q: Q, storeId: string, admin = false) =>
  many(
    q,
    `SELECT c.id, c.slug, c.title, c.description, c.image, ${admin ? "c.active, c.position, (SELECT COALESCE(json_agg(product_id ORDER BY position, product_id),'[]') FROM collection_products x WHERE x.collection_id=c.id) AS \"productIds\"," : ""}
    (SELECT count(*)::int FROM collection_products x JOIN products p ON p.id=x.product_id WHERE x.collection_id=c.id AND p.status='active') AS products FROM collections c WHERE c.store_id=$1 ${admin ? "" : "AND c.active"} ORDER BY c.position, c.title, c.id`,
    [storeId],
  );
export async function getCollection(q: Q, storeId: string, id: string) {
  return (
    (await one(q, "SELECT id, slug, title, description, image FROM collections WHERE store_id=$1 AND (id=$2 OR slug=$2) AND active", [
      storeId,
      id,
    ])) ?? fail("NOT_FOUND", "Collection not found")
  );
}
export async function createCollection(pool: Pool, storeId: string, b: z.infer<typeof collectionInput>, actor: string) {
  const id = newId("col");
  await tx(pool, async (c) => {
    await c.query("INSERT INTO collections (id,store_id,slug,title,description,image,active,position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [
      id,
      storeId,
      b.slug,
      b.title,
      b.description,
      b.image,
      b.active,
      b.position,
    ]);
    await audit(c, storeId, actor, "collection.created", id, { title: b.title });
  });
  return { id };
}
export async function updateCollection(
  pool: Pool,
  storeId: string,
  id: string,
  patch: z.infer<typeof collectionPatch>,
  sent: string[],
  actor: string,
) {
  const fields = sent.filter((k): k is keyof typeof patch => k in collectionPatch.shape);
  await tx(pool, async (c) => {
    if (!(await one(c, "SELECT 1 FROM collections WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])))
      fail("NOT_FOUND", "Collection not found");
    // The names of the fields and of the columns are the same here, and they come from the schema above.
    if (fields.length)
      await c.query(`UPDATE collections SET ${fields.map((k, i) => `${k}=$${i + 3}`).join(",")} WHERE store_id=$1 AND id=$2`, [
        storeId,
        id,
        ...fields.map((k) => patch[k]),
      ]);
    await audit(c, storeId, actor, "collection.updated", id, { fields });
  });
}
/** Replaces the products of a collection. Their order here is the order in the shop. */
export async function setCollectionProducts(pool: Pool, storeId: string, id: string, productIds: string[], actor: string) {
  const unique = [...new Set(productIds)];
  await tx(pool, async (c) => {
    if (!(await one(c, "SELECT 1 FROM collections WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])))
      fail("NOT_FOUND", "Collection not found");
    const known = (await one(c, "SELECT count(*)::int AS n FROM products WHERE store_id=$1 AND id = ANY($2)", [storeId, unique]))!.n;
    if (known !== unique.length) fail("PRODUCT_NOT_FOUND", "One of these products does not exist");
    await c.query("DELETE FROM collection_products WHERE collection_id=$1", [id]);
    await c.query(
      "INSERT INTO collection_products (store_id,collection_id,product_id,position) SELECT $1,$2,x.id,x.n FROM unnest($3::text[]) WITH ORDINALITY x(id,n)",
      [storeId, id, unique],
    );
    await audit(c, storeId, actor, "collection.updated", id, { products: unique.length });
  });
}
export async function deleteCollection(pool: Pool, storeId: string, id: string, actor: string) {
  const res = await pool.query("DELETE FROM collections WHERE store_id=$1 AND id=$2", [storeId, id]);
  if (!res.rowCount) fail("NOT_FOUND", "Collection not found");
  await audit(pool, storeId, actor, "collection.deleted", id);
}
