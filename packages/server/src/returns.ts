import type pg from "pg";
import { z } from "zod";
import { audit, many, newId, one, type Pool, type Q, tx } from "./db.js";
import { alertStore, enqueue } from "./email.js";
import { fail } from "./errors.js";
import { type EventType, emit } from "./events.js";
import { defaultLocation, putBack } from "./inventory.js";
import { getOrder, lockOrder } from "./orders.js";
import type { Payments } from "./payments.js";
import { returnValue } from "./pricing.js";
import { assertTransition, returnTransitions } from "./states.js";

const items = z
  .array(z.object({ orderItemId: z.string(), quantity: z.number().int().min(1).max(999) }).strict())
  .min(1)
  .max(100);
export const returnInput = z.object({ items, reason: z.string().trim().min(1).max(1000) }).strict();

const SELECT = `SELECT r.id, r.number, r.status, r.reason, r.staff_note AS "staffNote", r.refund_amount AS "refundAmount", r.order_id AS "orderId", o.number AS "orderNumber", o.email, o.currency, r.created_at AS "createdAt", r.updated_at AS "updatedAt",
  (SELECT json_agg(json_build_object('orderItemId',i.id,'title',i.title,'sku',i.sku,'quantity',t.quantity,'unitPrice',i.unit_price,'restocked',t.restocked) ORDER BY i.sku, i.id) FROM return_items t JOIN order_items i ON i.id=t.order_item_id WHERE t.return_id=r.id) AS items
  FROM returns r JOIN orders o ON o.id=r.order_id`;
export const listReturns = (
  q: Q,
  storeId: string,
  f: { orderId?: string; customerId?: string; status?: string; limit: number; offset: number },
) =>
  many(
    q,
    `${SELECT} WHERE r.store_id=$1 AND ($2::text IS NULL OR r.order_id=$2) AND ($3::text IS NULL OR o.customer_id=$3) AND ($4::text IS NULL OR r.status=$4) ORDER BY r.created_at DESC, r.id LIMIT $5 OFFSET $6`,
    [storeId, f.orderId ?? null, f.customerId ?? null, f.status ?? null, f.limit, f.offset],
  );
export async function getReturn(q: Q, storeId: string, id: string) {
  const row = (await one(q, `${SELECT} WHERE r.store_id=$1 AND r.id=$2`, [storeId, id])) ?? fail("NOT_FOUND", "Return not found");
  return { ...row, suggestedRefund: await worth(q, storeId, id) };
}
/**
 * What the returned items cost the customer, after discounts and with tax. Shipping is up to the store. Without what this return has paid
 * back already, and never more than is left to refund.
 */
async function worth(q: Q, storeId: string, returnId: string): Promise<number> {
  const { tax_inclusive } = (await one(q, "SELECT tax_inclusive FROM stores WHERE id=$1", [storeId]))!;
  const rows = await many(
    q,
    `SELECT i.unit_price AS "unitPrice", i.quantity, i.discount, i.tax, t.quantity AS returning, (SELECT COALESCE(sum(x.quantity),0)::int FROM return_items x JOIN returns r ON r.id=x.return_id
      WHERE x.order_item_id=i.id AND r.status='refunded' AND r.id<>$2) AS before FROM return_items t JOIN order_items i ON i.id=t.order_item_id WHERE t.store_id=$1 AND t.return_id=$2`,
    [storeId, returnId],
  );
  const { paid, refunded, mine } = (await one(
    q,
    `WITH p AS (SELECT id, amount FROM payments WHERE status='succeeded' AND order_id=(SELECT order_id FROM returns WHERE id=$1))
    SELECT (SELECT COALESCE(sum(amount),0) FROM p)::bigint AS paid, COALESCE(sum(r.amount),0)::bigint AS refunded, COALESCE(sum(r.amount) FILTER (WHERE r.group_key LIKE $2),0)::bigint AS mine
    FROM refunds r JOIN p ON p.id=r.payment_id WHERE r.status<>'failed'`,
    [returnId, refundsOf(returnId)],
  ))!;
  const cost = rows.reduce((n, r) => n + returnValue(r, r.before, r.returning, tax_inclusive), 0);
  return Math.max(0, Math.min(cost - mine, paid - refunded));
}

/** A customer asks to send something back. Only delivered goods, only within the store's window, and never more than was bought. */
export async function requestReturn(pool: Pool, storeId: string, orderId: string, input: z.infer<typeof returnInput>, actor: string) {
  const id = await tx(pool, async (c) => {
    const o = await lockOrder(c, storeId, orderId);
    const store = (await one(c, "SELECT return_window_days FROM stores WHERE id=$1", [storeId]))!;
    if (o.status === "cancelled" || o.status === "cancelling" || o.fulfillment_status === "unfulfilled")
      fail("RETURN_NOT_ALLOWED", "Only orders that were shipped can be returned");
    if (o.amount_due > 0)
      fail("RETURN_NOT_ALLOWED", "This order is not paid yet. A parcel that was not accepted goes back without a return.");
    const shipment = await one(c, "SELECT updated_at FROM shipments WHERE store_id=$1 AND order_id=$2", [storeId, orderId]);
    const since = shipment?.updated_at ?? o.created_at;
    if (actor === "customer" && Date.now() - since.getTime() > store.return_window_days * 86_400_000)
      fail("RETURN_NOT_ALLOWED", `Returns are possible for ${store.return_window_days} days after delivery`);
    const wanted = new Map<string, number>();
    for (const i of input.items) wanted.set(i.orderItemId, (wanted.get(i.orderItemId) ?? 0) + i.quantity);
    for (const [itemId, quantity] of wanted) {
      const item =
        (await one(
          c,
          `SELECT i.*, (SELECT COALESCE(sum(t.quantity),0)::int FROM return_items t JOIN returns r ON r.id=t.return_id WHERE t.order_item_id=i.id AND r.status NOT IN ('rejected','cancelled')) AS returned
        FROM order_items i WHERE i.store_id=$1 AND i.order_id=$2 AND i.id=$3`,
          [storeId, orderId, itemId],
        )) ?? fail("NOT_FOUND", "This item is not part of the order");
      if (!item.requires_shipping) fail("RETURN_NOT_ALLOWED", `${item.title} cannot be returned`);
      if (item.returned + quantity > item.quantity)
        fail("RETURN_NOT_ALLOWED", `You can return ${item.quantity - item.returned} more of ${item.title}`);
    }
    const { number } = (await one(c, "UPDATE stores SET return_counter=return_counter+1 WHERE id=$1 RETURNING return_counter AS number", [
      storeId,
    ]))!;
    const returnId = newId("ret");
    await c.query("INSERT INTO returns (id,store_id,order_id,number,reason,requested_by) VALUES ($1,$2,$3,$4,$5,$6)", [
      returnId,
      storeId,
      orderId,
      number,
      input.reason,
      actor,
    ]);
    for (const [itemId, quantity] of wanted)
      await c.query("INSERT INTO return_items (store_id,return_id,order_item_id,quantity) VALUES ($1,$2,$3,$4)", [
        storeId,
        returnId,
        itemId,
        quantity,
      ]);
    await audit(c, storeId, actor, "return.requested", returnId, { reason: input.reason });
    await tell(c, storeId, returnId, "return.requested", "We received your request", "We will look at it and write to you again.");
    await alertStore(c, storeId, "return_requested", { number, order: o.number, reason: input.reason }, `return_requested:${returnId}`);
    return returnId;
  });
  return getReturn(pool, storeId, id);
}
async function tell(c: Q, storeId: string, id: string, type: EventType, title: string, text: string, note?: string) {
  const r = await getReturn(c, storeId, id);
  await enqueue(c, storeId, r.email, "return_update", { number: r.number, title, text, note }, `${type}:${id}`);
  await emit(c, storeId, type, { return: r }, `${type}:${id}`);
}
async function move(c: pg.PoolClient, storeId: string, id: string, to: string, note?: string) {
  const r =
    (await one(c, "SELECT * FROM returns WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])) ?? fail("NOT_FOUND", "Return not found");
  assertTransition(returnTransitions, r.status, to);
  await c.query("UPDATE returns SET status=$2, staff_note=COALESCE($3,staff_note), updated_at=now() WHERE id=$1", [id, to, note ?? null]);
  return r;
}
export async function decideReturn(
  pool: Pool,
  storeId: string,
  id: string,
  decision: "approved" | "rejected",
  note: string | undefined,
  actor: string,
) {
  await tx(pool, async (c) => {
    await move(c, storeId, id, decision, note);
    await audit(c, storeId, actor, `return.${decision}`, id, { note });
    await tell(
      c,
      storeId,
      id,
      `return.${decision}`,
      decision === "approved" ? "Approved" : "Not approved",
      decision === "approved" ? "Please send the items back. We refund them after we have checked them." : "We cannot accept this return.",
      note,
    );
  });
  return getReturn(pool, storeId, id);
}
export async function cancelReturn(pool: Pool, storeId: string, id: string, orderId: string, actor: string) {
  await tx(pool, async (c) => {
    const r = await move(c, storeId, id, "cancelled");
    if (r.order_id !== orderId) fail("NOT_FOUND", "Return not found");
    await audit(c, storeId, actor, "return.cancelled", id);
  });
  return getReturn(pool, storeId, id);
}
/** The parcel arrived. Staff decide for each item whether it can be sold again. */
export async function receiveReturn(pool: Pool, storeId: string, id: string, restock: string[], note: string | undefined, actor: string) {
  await tx(pool, async (c) => {
    const r = await move(c, storeId, id, "received", note);
    const rows = await many(
      c,
      "SELECT t.order_item_id, t.quantity, i.variant_id FROM return_items t JOIN order_items i ON i.id=t.order_item_id WHERE t.store_id=$1 AND t.return_id=$2 ORDER BY i.variant_id",
      [storeId, id],
    );
    if (restock.some((x) => !rows.some((row) => row.order_item_id === x))) fail("NOT_FOUND", "This item is not part of the return");
    const back = rows.filter((row) => restock.includes(row.order_item_id));
    if (back.length) {
      const locationId = await defaultLocation(c, storeId);
      for (const row of back) await putBack(c, storeId, row.variant_id, [{ locationId, quantity: row.quantity }], "return", r.order_id);
      await c.query("UPDATE return_items SET restocked=true WHERE return_id=$1 AND order_item_id = ANY($2)", [
        id,
        back.map((b) => b.order_item_id),
      ]);
    }
    await audit(c, storeId, actor, "return.received", id, { restocked: restock, note });
    await tell(c, storeId, id, "return.received", "We have your items", "We will refund you shortly.");
  });
  return getReturn(pool, storeId, id);
}
/** All refunds of one return, also of earlier attempts. */
const refundsOf = (returnId: string) => `return\\_${returnId}\\_%`;
/**
 * Pays the customer back. Calling it again continues the same refund. One that was declined, or refused because less is left to refund,
 * may be tried again with a new amount. Zero closes the return without paying, for example when the whole order was refunded already.
 */
export async function refundReturn(pool: Pool, payments: Payments, storeId: string, id: string, amount: number | undefined, actor: string) {
  const { orderId } = await getReturn(pool, storeId, id);
  // Decided while the order is locked. Two people who press the button at the same moment get the same refund.
  const refund = await payments.refundOrder(
    storeId,
    orderId,
    async (c) => {
      const r = (await one(c, "SELECT * FROM returns WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id]))!;
      assertTransition(returnTransitions, r.status, "refunded");
      const running = (await one(
        c,
        "SELECT count(*)::int AS parts, COALESCE(sum(amount),0)::bigint AS amount, COALESCE(bool_or(status='failed'),false) AS failed FROM refunds WHERE store_id=$1 AND group_key=$2",
        [storeId, r.refund_key],
      ))!;
      if (running.parts && !running.failed) return { key: r.refund_key, amount: running.amount };
      if (amount === 0) {
        await c.query(
          "UPDATE returns SET status='refunded', refund_amount=(SELECT COALESCE(sum(amount),0) FROM refunds WHERE store_id=$2 AND group_key LIKE $3 AND status='succeeded'), updated_at=now() WHERE id=$1",
          [id, storeId, refundsOf(id)],
        );
        await audit(c, storeId, actor, "return.refunded", id, { amount: 0 });
        await tell(c, storeId, id, "return.refunded", "Finished", "Your return is complete. Nothing more is refunded for it.");
        return null;
      }
      const value = amount ?? (await worth(c, storeId, id));
      if (value <= 0) fail("VALIDATION_ERROR", "Nothing is left to refund. Enter 0 to close the return without paying.");
      const { n } = (await one(c, "SELECT count(DISTINCT group_key)::int AS n FROM refunds WHERE store_id=$1 AND group_key LIKE $2", [
        storeId,
        refundsOf(id),
      ]))!;
      const key = `return_${id}_${n}`;
      await c.query("UPDATE returns SET refund_key=$2, refund_amount=$3, updated_at=now() WHERE id=$1", [id, key, value]);
      return { key, amount: value, reason: "Return" };
    },
    actor,
  );
  if (refund?.status === "failed") fail("REFUND_FAILED", "The refund was declined. Try again or refund in another way.");
  if (refund) await settleReturn(pool, storeId, refund.key);
  return { return: await getReturn(pool, storeId, id), refund, order: await getOrder(pool, storeId, orderId, null) };
}
/** Closes the return once every part of its refund has gone through. */
export async function settleReturn(pool: Pool, storeId: string, groupKey: string) {
  if (!groupKey.startsWith("return_")) return;
  await tx(pool, async (c) => {
    const r = await one(c, "SELECT id, status FROM returns WHERE store_id=$1 AND refund_key=$2 FOR UPDATE", [storeId, groupKey]);
    if (
      r?.status !== "received" ||
      (await one(c, "SELECT 1 FROM refunds WHERE store_id=$1 AND group_key=$2 AND status<>'succeeded'", [storeId, groupKey]))
    )
      return;
    await c.query(
      "UPDATE returns SET status='refunded', refund_amount=(SELECT sum(amount) FROM refunds WHERE store_id=$2 AND group_key LIKE $3 AND status='succeeded'), updated_at=now() WHERE id=$1",
      [r.id, storeId, refundsOf(r.id)],
    );
    await audit(c, storeId, "system", "return.refunded", r.id);
    await tell(c, storeId, r.id, "return.refunded", "Refunded", "Your money is on its way back to you.");
  });
}
