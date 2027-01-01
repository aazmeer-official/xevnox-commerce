import { z } from "zod";
import { audit, many, newId, one, type Pool, type Q, tx } from "./db.js";
import { fail } from "./errors.js";
import { emit } from "./events.js";

export const reviewInput = z
  .object({
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().max(120).default(""),
    body: z.string().trim().max(4000).default(""),
  })
  .strict();
const SELECT = `SELECT r.id, r.product_id AS "productId", p.title AS "productTitle", p.slug AS "productSlug", r.author, r.rating, r.title, r.body, r.reply, r.status, r.created_at AS "createdAt" FROM reviews r JOIN products p ON p.id=r.product_id`;

/** Only people who received the product can review it, once each. Writing again replaces the earlier review. */
export async function saveReview(
  pool: Pool,
  storeId: string,
  customer: { id: string; name: string },
  productId: string,
  input: z.infer<typeof reviewInput>,
) {
  return tx(pool, async (c) => {
    const product =
      (await one(c, "SELECT id FROM products WHERE store_id=$1 AND (id=$2 OR slug=$2) AND status<>'draft'", [storeId, productId])) ??
      fail("PRODUCT_NOT_FOUND", "Product not found");
    const bought = await one(
      c,
      "SELECT 1 FROM orders o JOIN order_items i ON i.store_id=o.store_id AND i.order_id=o.id WHERE o.store_id=$1 AND o.customer_id=$2 AND i.product_id=$3 AND o.status<>'cancelled' AND o.fulfillment_status<>'unfulfilled' LIMIT 1",
      [storeId, customer.id, product.id],
    );
    if (!bought) fail("FORBIDDEN", "You can review a product after it was sent to you");
    const { reviews_need_approval: check } = (await one(c, "SELECT reviews_need_approval FROM stores WHERE id=$1", [storeId]))!;
    // Only the first name is shown to others.
    const author = customer.name.trim().split(/\s+/)[0]!.slice(0, 60);
    const { id } = (await one(
      c,
      `INSERT INTO reviews (id,store_id,product_id,customer_id,author,rating,title,body,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (product_id,customer_id) WHERE customer_id IS NOT NULL DO UPDATE SET author=EXCLUDED.author, rating=EXCLUDED.rating, title=EXCLUDED.title, body=EXCLUDED.body, status=EXCLUDED.status, updated_at=now() RETURNING id`,
      [newId("rev"), storeId, product.id, customer.id, author, input.rating, input.title, input.body, check ? "pending" : "approved"],
    ))!;
    const review = await one(c, `${SELECT} WHERE r.id=$1`, [id]);
    await emit(c, storeId, "review.created", { review });
    return review;
  });
}
export async function removeOwnReview(q: Q, storeId: string, customerId: string, productId: string) {
  const res = await q.query(
    "DELETE FROM reviews r USING products p WHERE p.id=r.product_id AND r.store_id=$1 AND r.customer_id=$2 AND (p.id=$3 OR p.slug=$3)",
    [storeId, customerId, productId],
  );
  if (!res.rowCount) fail("NOT_FOUND", "Review not found");
}
export const myReviews = (q: Q, storeId: string, customerId: string) =>
  many(q, `${SELECT} WHERE r.store_id=$1 AND r.customer_id=$2 ORDER BY r.created_at DESC`, [storeId, customerId]);
export async function productReviews(q: Q, storeId: string, productId: string, f: { limit: number; offset: number }) {
  const product =
    (await one(q, "SELECT id FROM products WHERE store_id=$1 AND (id=$2 OR slug=$2) AND status='active'", [storeId, productId])) ??
    fail("PRODUCT_NOT_FOUND", "Product not found");
  const counts = await many(q, "SELECT rating, count(*)::int AS n FROM reviews WHERE product_id=$1 AND status='approved' GROUP BY 1", [
    product.id,
  ]);
  const total = counts.reduce((n, r) => n + r.n, 0);
  const items = await many(
    q,
    `SELECT id, author, rating, title, body, reply, created_at AS "createdAt" FROM reviews WHERE product_id=$1 AND status='approved' ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`,
    [product.id, f.limit, f.offset],
  );
  return {
    items,
    total,
    limit: f.limit,
    offset: f.offset,
    average: total ? Math.round((counts.reduce((n, r) => n + r.rating * r.n, 0) / total) * 10) / 10 : null,
    distribution: Object.fromEntries([5, 4, 3, 2, 1].map((stars) => [stars, counts.find((r) => r.rating === stars)?.n ?? 0])),
  };
}

// ---- For staff ----
export const listReviews = (q: Q, storeId: string, f: { status?: string; limit: number; offset: number }) =>
  many(
    q,
    `${SELECT} WHERE r.store_id=$1 AND ($2::text IS NULL OR r.status=$2) ORDER BY r.status='pending' DESC, r.created_at DESC, r.id LIMIT $3 OFFSET $4`,
    [storeId, f.status ?? null, f.limit, f.offset],
  );
export const reviewPatch = z
  .object({ status: z.enum(["approved", "rejected"]), reply: z.string().trim().max(2000).nullable() })
  .partial()
  .strict();
export async function moderateReview(pool: Pool, storeId: string, id: string, patch: z.infer<typeof reviewPatch>, actor: string) {
  return tx(pool, async (c) => {
    const before =
      (await one(c, "SELECT status FROM reviews WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])) ??
      fail("NOT_FOUND", "Review not found");
    await c.query(
      "UPDATE reviews SET status=COALESCE($2,status), reply=CASE WHEN $3 THEN $4 ELSE reply END, updated_at=now() WHERE id=$1",
      [id, patch.status ?? null, patch.reply !== undefined, patch.reply || null],
    );
    await audit(c, storeId, actor, "review.moderated", id, patch);
    const review = await one(c, `${SELECT} WHERE r.id=$1`, [id]);
    if (patch.status === "approved" && before.status !== "approved") await emit(c, storeId, "review.approved", { review });
    return review;
  });
}
