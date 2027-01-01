import { randomInt } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import { type Line, physical } from "./checkout.js";
import { audit, many, newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { enqueue } from "./email.js";
import { fail } from "./errors.js";
import { emit, emitAll } from "./events.js";
import { capture, issue, settleOrderCards } from "./gift-cards.js";
import { byVariant, putBack, takeReserved } from "./inventory.js";
import { allocate } from "./pricing.js";
import { assertTransition, checkoutTransitions, fulfillmentTransitions, orderTransitions, shipmentTransitions } from "./states.js";

const REFUNDED = (kind: string) =>
  `(SELECT COALESCE(sum(r.amount),0)::bigint FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.store_id=o.store_id AND p.order_id=o.id AND r.status='${kind}')`;
const SELECT = `SELECT o.id, o.number, o.email, o.currency, o.subtotal, o.discount, o.discount_label AS "discountLabel", o.discounts, o.shipping, o.shipping_label AS "shippingLabel", o.tax, o.tax_lines AS "taxLines", o.total, o.status,
  o.payment_status AS "paymentStatus", o.amount_due AS "amountDue", o.fulfillment_status AS "fulfillmentStatus", o.requires_shipping AS "requiresShipping", s.tracking_number AS "trackingNumber", o.note, o.metadata,
  o.customer_id AS "customerId", NULLIF(o.shipping_address,'{}') AS "shippingAddress", CASE WHEN o.billing_address ? 'name' THEN o.billing_address END AS "billingAddress", o.created_at AS "createdAt",
  ${REFUNDED("succeeded")} AS refunded, ${REFUNDED("pending")} AS "refundPending",
  CASE WHEN s.id IS NOT NULL THEN json_build_object('id',s.id,'status',s.status,'carrier',s.carrier,'trackingNumber',s.tracking_number,'trackingUrl',s.tracking_url,'createdAt',s.created_at,'updatedAt',s.updated_at) END AS shipment,
  (SELECT COALESCE(json_agg(json_build_object('id',p.id,'provider',p.provider,'amount',p.amount,'status',p.status,'giftCardHint',g.code_hint,'disputeStatus',p.dispute_status) ORDER BY p.provider='gift_card', p.created_at, p.id),'[]')
    FROM payments p LEFT JOIN gift_cards g ON g.id=p.gift_card_id WHERE p.store_id=o.store_id AND p.order_id=o.id) AS payments,
  (SELECT json_agg(json_build_object('id',i.id,'productId',i.product_id,'variantId',i.variant_id,'title',i.title,'sku',i.sku,'unitPrice',i.unit_price,'quantity',i.quantity,'discount',i.discount,'tax',i.tax,'requiresShipping',i.requires_shipping,'metadata',i.metadata) ORDER BY i.sku, i.id)
   FROM order_items i WHERE i.store_id=o.store_id AND i.order_id=o.id) AS items FROM orders o LEFT JOIN shipments s ON s.store_id=o.store_id AND s.order_id=o.id`;
/** paymentId is the payment that refunds usually go to. Orders paid in several parts list all of them in payments. */
const shape = (row: any) => ({ ...row, paymentId: (row.payments[0]?.id as string | undefined) ?? null });

export interface OrderFilter {
  customerId?: string | null;
  status?: string;
  fulfillment?: string;
  payment?: string;
  search?: string;
  limit: number;
  offset: number;
}
export async function listOrders(q: Q, storeId: string, f: OrderFilter) {
  const params: unknown[] = [storeId];
  let where = "o.store_id=$1";
  if (f.customerId) where += ` AND o.customer_id=$${params.push(f.customerId)}`;
  if (f.status) where += ` AND o.status=$${params.push(f.status)}`;
  if (f.fulfillment) where += ` AND o.fulfillment_status=$${params.push(f.fulfillment)}`;
  if (f.payment) where += ` AND o.payment_status=$${params.push(f.payment)}`;
  const search = f.search?.trim();
  if (search) {
    const number = Number(search.match(/^#?(\d{1,15})$/)?.[1] ?? -1);
    // Each way of searching uses an index of its own. One condition with OR across two tables would read every order.
    where += ` AND o.id IN (SELECT id FROM orders WHERE store_id=$1 AND number=$${params.push(number)}
      UNION ALL SELECT order_id FROM shipments WHERE store_id=$1 AND tracking_number=$${params.push(search)}
      UNION ALL SELECT id FROM orders WHERE store_id=$1 AND (email || ' ' || COALESCE(shipping_address->>'name', '')) ILIKE $${params.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`)})`;
  }
  // First the ids of this page, then the details of those orders only.
  const page = `SELECT o.id FROM orders o WHERE ${where} ORDER BY o.number DESC LIMIT $${params.push(f.limit)} OFFSET $${params.push(f.offset)}`;
  return (await many(q, `${SELECT} WHERE o.id IN (${page}) ORDER BY o.number DESC`, params)).map(shape);
}
export async function getOrder(q: Q, storeId: string, id: string, customerId: string | null) {
  const row = await one(q, `${SELECT} WHERE o.store_id=$1 AND o.id=$2 AND ($3::text IS NULL OR o.customer_id=$3)`, [
    storeId,
    id,
    customerId,
  ]);
  return row ? shape(row) : fail("ORDER_NOT_FOUND", "Order not found");
}
export async function lockOrder(q: Q, storeId: string, id: string) {
  return (
    (await one(q, "SELECT * FROM orders WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])) ??
    fail("ORDER_NOT_FOUND", "Order not found")
  );
}

// ---- Creating an order ----
/**
 * Turns a paid checkout into an order. Everything happens in the caller's transaction: stock leaves the shelf, gift cards are
 * charged, and emails and events are queued, or none of it happens. orders.checkout_id is unique, so there is never a second order.
 * `due` is what the customer pays in cash on delivery. Such an order is not paid yet, and nothing here says that it is.
 */
export async function placeOrder(c: pg.PoolClient, co: any, paymentId: string | null, publicUrl?: string, due = 0): Promise<string> {
  assertTransition(checkoutTransitions, co.status, "completed");
  const storeId = co.store_id as string;
  const orderId = newId("ord");
  const gross = (co.lines as Line[]).map((l) => l.unitPrice * l.quantity);
  const shared = { discount: allocate(co.discount, gross), tax: allocate(co.tax, gross) };
  const lines = (co.lines as Line[]).map((l, i) => ({
    ...l,
    id: newId("oi"),
    kind: l.kind ?? ("physical" as const),
    discount: l.discount ?? shared.discount[i]!,
    tax: l.tax ?? shared.tax[i]!,
  }));
  const goods = physical(lines) as typeof lines;
  const places = new Map<string, { locationId: string; quantity: number }[]>();
  for (const l of byVariant(goods)) places.set(l.id, await takeReserved(c, storeId, l, orderId));

  await c.query(
    `INSERT INTO orders (id,store_id,number,checkout_id,customer_id,email,shipping_address,billing_address,currency,subtotal,discount,shipping,tax,total,discount_label,shipping_label,discounts,tax_lines,note,metadata,requires_shipping,fulfillment_status,amount_due,payment_status)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
    [
      orderId,
      storeId,
      -randomInt(1, 2 ** 47), // Nobody sees this one. The real number is given at the end.
      co.id,
      co.customer_id,
      co.email,
      co.shipping_address,
      co.billing_address,
      co.currency,
      co.subtotal,
      co.discount,
      co.shipping,
      co.tax,
      co.total,
      co.discount_label,
      co.shipping_label,
      JSON.stringify(co.discounts),
      JSON.stringify(co.tax_lines),
      co.note,
      co.metadata,
      goods.length > 0,
      goods.length ? "unfulfilled" : "delivered",
      due,
      due ? "pending" : "paid",
    ],
  );
  for (const l of lines) {
    await c.query(
      "INSERT INTO order_items (id,store_id,order_id,variant_id,product_id,title,sku,unit_price,quantity,discount,tax,requires_shipping,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
      [
        l.id,
        storeId,
        orderId,
        l.variantId,
        l.productId ?? (await one(c, "SELECT product_id FROM variants WHERE id=$1", [l.variantId]))?.product_id ?? null,
        l.title,
        l.sku,
        l.unitPrice,
        l.quantity,
        l.discount,
        l.tax,
        l.kind === "physical",
        l.metadata ?? {},
      ],
    );
    for (const p of places.get(l.id) ?? [])
      await c.query("INSERT INTO order_item_stock VALUES ($1,$2,$3,$4)", [storeId, l.id, p.locationId, p.quantity]);
  }
  if (paymentId) await c.query("UPDATE payments SET order_id=$2, updated_at=now() WHERE id=$1", [paymentId, orderId]);
  await capture(c, storeId, co.id, orderId);
  for (const l of lines.filter((x) => x.kind === "gift_card")) {
    for (let n = 0; n < l.quantity; n++)
      await issue(c, storeId, {
        amount: l.unitPrice,
        source: "order",
        sourceOrderId: orderId,
        actor: "checkout",
        recipientEmail: l.metadata?.recipientEmail ?? co.email,
        recipientName: l.metadata?.recipientName,
        message: l.metadata?.message,
      });
  }
  const downloads = await grantDownloads(
    c,
    storeId,
    orderId,
    lines.filter((l) => l.kind === "digital"),
    publicUrl,
  );

  await c.query("UPDATE checkouts SET status='completed' WHERE id=$1", [co.id]);
  await c.query("UPDATE carts SET status='converted' WHERE id=$1", [co.cart_id]);
  const token = await orderLink(c, storeId, orderId);
  // Numbers have no gaps, so orders of one store have to take them one after the other. From here to the end every other order waits.
  const { number } = (await one(
    c,
    `WITH n AS (UPDATE stores SET order_counter=order_counter+1 WHERE id=$1 RETURNING order_counter)
    UPDATE orders SET number=n.order_counter FROM n WHERE id=$2 RETURNING number`,
    [storeId, orderId],
  ))!;
  await enqueue(
    c,
    storeId,
    co.email,
    "order_confirmed",
    {
      number,
      total: co.total,
      currency: co.currency,
      items: lines.map((l) => `${l.quantity} x ${l.title}`),
      downloads,
      token,
      due,
    },
    `order:${orderId}`,
  );
  const order = await getOrder(c, storeId, orderId, null);
  await emitAll(c, storeId, [
    { type: "checkout.completed", data: { checkoutId: co.id, orderId }, dedupeKey: `checkout.completed:${co.id}` },
    { type: "order.created", data: { order }, dedupeKey: `order.created:${orderId}` },
    ...(due ? [] : [{ type: "order.paid" as const, data: { order }, dedupeKey: `order.paid:${orderId}` }]),
  ]);
  return orderId;
}

/** A link that opens this one order without signing in, for guests. Only its hash is stored. */
export async function orderLink(c: Q, storeId: string, orderId: string): Promise<string> {
  const token = newToken();
  await c.query("INSERT INTO order_links (token_hash,store_id,order_id,expires_at) VALUES ($1,$2,$3, now() + interval '90 days')", [
    sha256(token),
    storeId,
    orderId,
  ]);
  return token;
}
export async function orderByLink(q: Q, storeId: string, token: string): Promise<string> {
  return (
    (await one(q, "SELECT order_id FROM order_links WHERE store_id=$1 AND token_hash=$2 AND expires_at > now()", [storeId, sha256(token)]))
      ?.order_id ?? fail("ORDER_NOT_FOUND", "This link is invalid or has expired")
  );
}

// ---- Digital products ----
const DOWNLOADS_PER_ITEM = 5;
async function grantDownloads(c: pg.PoolClient, storeId: string, orderId: string, lines: Line[], publicUrl?: string) {
  const links: { filename: string; url: string }[] = [];
  for (const l of lines) {
    for (const f of await many(c, "SELECT id, filename FROM digital_files WHERE store_id=$1 AND variant_id=$2 ORDER BY filename", [
      storeId,
      l.variantId,
    ])) {
      const token = newToken();
      const added = await c.query(
        "INSERT INTO downloads (store_id,order_id,file_id,token_hash,remaining,expires_at) VALUES ($1,$2,$3,$4,$5, now() + interval '30 days') ON CONFLICT DO NOTHING",
        [storeId, orderId, f.id, sha256(token), DOWNLOADS_PER_ITEM * l.quantity],
      );
      if (added.rowCount && publicUrl) links.push({ filename: f.filename, url: `${publicUrl.replace(/\/$/, "")}/v1/downloads/${token}` });
    }
  }
  return links;
}
export const listDownloads = (q: Q, storeId: string, orderId: string) =>
  many(
    q,
    `SELECT f.id, f.filename, f.size, d.remaining, d.expires_at AS "expiresAt" FROM downloads d JOIN digital_files f ON f.store_id=d.store_id AND f.id=d.file_id WHERE d.store_id=$1 AND d.order_id=$2 ORDER BY f.filename`,
    [storeId, orderId],
  );
/** Counts the download before the file is sent. Two requests at once cannot both use the last one. */
export async function useDownload(
  q: Q,
  key: { token: string } | { storeId: string; orderId: string; fileId: string },
): Promise<{ storageKey: string; filename: string; contentType: string }> {
  const [where, params] =
    "token" in key
      ? ["d.token_hash=$1", [sha256(key.token)]]
      : ["d.store_id=$1 AND d.order_id=$2 AND d.file_id=$3", [key.storeId, key.orderId, key.fileId]];
  const row = await one(
    q,
    `UPDATE downloads d SET remaining=d.remaining-1 FROM digital_files f, orders o WHERE ${where} AND f.store_id=d.store_id AND f.id=d.file_id AND o.store_id=d.store_id AND o.id=d.order_id AND d.remaining > 0 AND d.expires_at > now()
    AND o.status<>'cancelled' AND o.payment_status<>'refunded' RETURNING f.storage_key AS "storageKey", f.filename, f.content_type AS "contentType"`,
    params as unknown[],
  );
  return row ?? fail("NOT_FOUND", "This download has expired or was used too often");
}

// ---- Shipping ----
export const shipmentInput = z
  .object({
    carrier: z.string().max(100).optional(),
    trackingNumber: z.string().max(100).optional(),
    trackingUrl: z.url({ protocol: /^https?$/ }).optional(),
  })
  .strict();
export const shipmentPatch = shipmentInput.extend({ status: z.enum(["in_transit", "delivered", "returned"]).optional() });

/** One shipment covers the whole order. The order's fulfilment status always follows the shipment. */
export async function createShipment(pool: Pool, storeId: string, orderId: string, input: z.infer<typeof shipmentInput>, actor = "system") {
  return tx(pool, async (c) => {
    const o = await lockOrder(c, storeId, orderId);
    if (o.status === "cancelled" || o.status === "cancelling") fail("INVALID_STATE_TRANSITION", "Order is cancelled");
    if (o.payment_status === "refunded") fail("INVALID_STATE_TRANSITION", "Order is fully refunded");
    assertTransition(fulfillmentTransitions, o.fulfillment_status, "shipped");
    const id = newId("shp");
    await c.query("INSERT INTO shipments (id,store_id,order_id,carrier,tracking_number,tracking_url) VALUES ($1,$2,$3,$4,$5,$6)", [
      id,
      storeId,
      orderId,
      input.carrier ?? null,
      input.trackingNumber ?? null,
      input.trackingUrl ?? null,
    ]);
    await c.query("UPDATE orders SET fulfillment_status='shipped', tracking_number=$2 WHERE id=$1", [
      orderId,
      input.trackingNumber ?? null,
    ]);
    await enqueue(
      c,
      storeId,
      o.email,
      "order_shipped",
      {
        number: o.number,
        carrier: input.carrier,
        tracking: input.trackingNumber,
        trackingUrl: input.trackingUrl,
        due: o.amount_due,
        currency: o.currency,
        token: await orderLink(c, storeId, orderId),
      },
      `shipped:${orderId}`,
    );
    await audit(c, storeId, actor, "shipment.created", orderId, input);
    const order = await getOrder(c, storeId, orderId, null);
    await emit(c, storeId, "order.shipped", { order }, `order.shipped:${orderId}`);
    return order;
  });
}
export async function updateShipment(pool: Pool, storeId: string, orderId: string, patch: z.infer<typeof shipmentPatch>, actor = "system") {
  return tx(pool, async (c) => {
    const o = await lockOrder(c, storeId, orderId);
    const s = await one(c, "SELECT * FROM shipments WHERE store_id=$1 AND order_id=$2 FOR UPDATE", [storeId, orderId]);
    if (!s) fail("NOT_FOUND", "This order has no shipment yet");
    if (patch.status) assertTransition(shipmentTransitions, s.status, patch.status);
    await c.query(
      `UPDATE shipments SET status=COALESCE($3,status), carrier=COALESCE($4,carrier), tracking_number=COALESCE($5,tracking_number), tracking_url=COALESCE($6,tracking_url), updated_at=now() WHERE store_id=$1 AND order_id=$2`,
      [storeId, orderId, patch.status ?? null, patch.carrier ?? null, patch.trackingNumber ?? null, patch.trackingUrl ?? null],
    );
    if (patch.trackingNumber) await c.query("UPDATE orders SET tracking_number=$2 WHERE id=$1", [orderId, patch.trackingNumber]);
    if (patch.status === "delivered") {
      await c.query("UPDATE orders SET fulfillment_status='delivered' WHERE id=$1", [orderId]);
      await enqueue(
        c,
        storeId,
        o.email,
        "order_delivered",
        { number: o.number, token: await orderLink(c, storeId, orderId) },
        `delivered:${orderId}`,
      );
    }
    await audit(c, storeId, actor, "shipment.updated", orderId, patch);
    const order = await getOrder(c, storeId, orderId, null);
    if (patch.status === "delivered") await emit(c, storeId, "order.delivered", { order }, `order.delivered:${orderId}`);
    else await emit(c, storeId, "order.updated", { order });
    return order;
  });
}
export async function markProcessing(pool: Pool, storeId: string, orderId: string, actor = "system") {
  return tx(pool, async (c) => {
    const o = await lockOrder(c, storeId, orderId);
    // "cancelling" may only leave through the refund flow.
    if (o.status !== "confirmed") assertTransition({ ...orderTransitions, cancelling: [] }, o.status, "processing");
    await c.query("UPDATE orders SET status='processing' WHERE id=$1", [orderId]);
    await audit(c, storeId, actor, "order.processing", orderId);
    const order = await getOrder(c, storeId, orderId, null);
    await emit(c, storeId, "order.updated", { order });
    return order;
  });
}

/** What an order's payment status must be. Also one of the integrity checks, so both always mean the same. `o` is the order, `n` what was refunded. */
export const PAYMENT_STATUS = `CASE WHEN o.amount_due > 0 THEN 'pending' WHEN n = 0 THEN CASE WHEN o.uncollected > 0 THEN 'cancelled' ELSE 'paid' END
  WHEN n >= o.total - o.uncollected THEN 'refunded' ELSE 'partially_refunded' END`;
/** The order's payment status always follows from the cash still due and the refunds that really went through. */
export async function updatePaymentStatus(c: Q, orderId: string) {
  await c.query(
    `UPDATE orders o SET payment_status = ${PAYMENT_STATUS}
    FROM (SELECT COALESCE(sum(r.amount),0) AS n FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=$1 AND r.status='succeeded') r WHERE o.id=$1`,
    [orderId],
  );
}

// ---- Cancelling ----
/**
 * Finishes an order that is being cancelled, once every refund has a final result. Called after each refund and by the worker,
 * so it does not matter where an earlier attempt stopped. Stock goes back only when all the money is really on its way to the customer.
 */
export async function finishCancel(
  pool: Pool,
  storeId: string,
  orderId: string,
  actor = "system",
): Promise<"cancelled" | "waiting" | "reverted"> {
  return tx(pool, async (c) => {
    const o = await lockOrder(c, storeId, orderId);
    if (o.status === "cancelled") return "cancelled";
    if (o.status !== "cancelling") return "reverted";
    const money = (await one(
      c,
      `SELECT (SELECT COALESCE(sum(amount),0)::bigint FROM payments WHERE store_id=$1 AND order_id=$2 AND status='succeeded') AS paid,
      COALESCE(sum(r.amount) FILTER (WHERE r.status='succeeded'),0)::bigint AS returned, COALESCE(sum(r.amount) FILTER (WHERE r.status='pending'),0)::bigint AS pending
      FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.store_id=$1 AND p.order_id=$2`,
      [storeId, orderId],
    ))!;
    if (money.pending > 0) return "waiting";
    if (money.returned < money.paid) {
      // A refund was declined. The order is a normal order again: nothing is restocked and staff can try another way.
      await c.query("UPDATE orders SET status=COALESCE(cancel_from,'confirmed'), cancel_from=NULL WHERE id=$1", [orderId]);
      await settleOrderCards(c, storeId, orderId, "active", actor);
      await audit(c, storeId, actor, "order.cancel_reverted", orderId, { paid: money.paid, returned: money.returned });
      await emit(c, storeId, "order.updated", { order: await getOrder(c, storeId, orderId, null) });
      return "reverted";
    }
    const stock = await many(
      c,
      `SELECT i.variant_id AS "variantId", s.location_id AS "locationId", sum(s.quantity)::int AS quantity FROM order_items i JOIN order_item_stock s ON s.order_item_id=i.id
      WHERE i.store_id=$1 AND i.order_id=$2 GROUP BY 1,2 ORDER BY 1,2`,
      [storeId, orderId],
    );
    for (const s of stock) await putBack(c, storeId, s.variantId, [s], "cancel", orderId);
    await settleOrderCards(c, storeId, orderId, "cancelled", actor);
    // Cash that was never handed over is not a refund. It is written down as what did not come.
    await c.query("UPDATE payments SET status='cancelled', updated_at=now() WHERE store_id=$1 AND order_id=$2 AND status='pending'", [
      storeId,
      orderId,
    ]);
    await c.query("UPDATE orders SET status='cancelled', cancel_from=NULL, uncollected=amount_due, amount_due=0 WHERE id=$1", [orderId]);
    await updatePaymentStatus(c, orderId);
    await enqueue(
      c,
      storeId,
      o.email,
      "order_cancelled",
      { number: o.number, nothingPaid: money.paid === 0 && o.total > 0 },
      `cancelled:${orderId}`,
    );
    await audit(c, storeId, actor, "order.cancelled", orderId);
    await emit(c, storeId, "order.cancelled", { order: await getOrder(c, storeId, orderId, null) }, `order.cancelled:${orderId}`);
    return "cancelled";
  });
}

// ---- Notes and history ----
export async function addNote(pool: Pool, storeId: string, orderId: string, body: string, actor: string) {
  await getOrder(pool, storeId, orderId, null);
  return one(
    pool,
    `INSERT INTO order_notes (id,store_id,order_id,author,body) VALUES ($1,$2,$3,$4,$5) RETURNING id, author, body, created_at AS "createdAt"`,
    [newId("note"), storeId, orderId, actor, body],
  );
}
/** Everything that happened to an order, from the audit log, its payments, refunds, returns and staff notes, oldest first. */
export const timeline = (q: Q, storeId: string, orderId: string) =>
  many(
    q,
    `SELECT at, kind, actor, data FROM (
      SELECT created_at AS at, 'order.placed' AS kind, 'customer' AS actor, '{}'::jsonb AS data FROM orders WHERE store_id=$1 AND id=$2
      UNION ALL SELECT created_at, action, actor, data FROM audit_logs WHERE store_id=$1 AND target=$2
      UNION ALL SELECT a.created_at, a.action, a.actor, a.data FROM audit_logs a JOIN payments p ON p.id=a.target WHERE a.store_id=$1 AND p.store_id=$1 AND p.order_id=$2
      UNION ALL SELECT a.created_at, a.action, a.actor, a.data FROM audit_logs a JOIN returns r ON r.id=a.target WHERE a.store_id=$1 AND r.store_id=$1 AND r.order_id=$2
      UNION ALL SELECT created_at, 'note', author, jsonb_build_object('body', body) FROM order_notes WHERE store_id=$1 AND order_id=$2
    ) x ORDER BY at, kind`,
    [storeId, orderId],
  );
/** Customer-facing view for guests: no internal ids of payments and no staff data. */
export async function trackOrder(q: Q, storeId: string, token: string) {
  const id = await orderByLink(q, storeId, token);
  const { metadata: _m, customerId: _c, paymentId: _p, ...order } = await getOrder(q, storeId, id, null);
  return { ...order, downloads: await listDownloads(q, storeId, id) };
}
