import { z } from "zod";
import { audit, many, newId, one, type Pool, type Q, tx } from "./db.js";
import { enqueue } from "./email.js";
import { fail } from "./errors.js";
import { emit } from "./events.js";
import { assertTransition, fulfillmentTransitions, orderTransitions, shipmentTransitions } from "./states.js";

const SELECT = `SELECT o.id, o.number, o.email, o.currency, o.subtotal, o.discount, o.discount_label AS "discountLabel", o.shipping, o.shipping_label AS "shippingLabel", o.tax, o.total, o.status,
  o.payment_status AS "paymentStatus", o.fulfillment_status AS "fulfillmentStatus", s.tracking_number AS "trackingNumber",
  o.payment_id AS "paymentId", o.customer_id AS "customerId", o.shipping_address AS "shippingAddress", o.billing_address AS "billingAddress", o.created_at AS "createdAt",
  (SELECT COALESCE(sum(r.amount),0)::bigint FROM refunds r WHERE r.payment_id=o.payment_id AND r.status='succeeded') AS refunded,
  CASE WHEN s.id IS NOT NULL THEN json_build_object('id',s.id,'status',s.status,'carrier',s.carrier,'trackingNumber',s.tracking_number,'trackingUrl',s.tracking_url,'createdAt',s.created_at,'updatedAt',s.updated_at) END AS shipment,
  (SELECT json_agg(json_build_object('variantId',i.variant_id,'title',i.title,'sku',i.sku,'unitPrice',i.unit_price,'quantity',i.quantity) ORDER BY i.sku)
   FROM order_items i WHERE i.store_id=o.store_id AND i.order_id=o.id) AS items FROM orders o LEFT JOIN shipments s ON s.store_id=o.store_id AND s.order_id=o.id`;

export interface OrderFilter {
  customerId?: string | null;
  status?: string;
  limit: number;
  offset: number;
}
export async function listOrders(q: Q, storeId: string, f: OrderFilter) {
  return many(
    q,
    `${SELECT} WHERE o.store_id=$1 AND ($2::text IS NULL OR o.customer_id=$2) AND ($3::text IS NULL OR o.status=$3) ORDER BY o.number DESC LIMIT $4 OFFSET $5`,
    [storeId, f.customerId ?? null, f.status ?? null, f.limit, f.offset],
  );
}
export async function getOrder(q: Q, storeId: string, id: string, customerId: string | null) {
  const row = await one(q, `${SELECT} WHERE o.store_id=$1 AND o.id=$2 AND ($3::text IS NULL OR o.customer_id=$3)`, [
    storeId,
    id,
    customerId,
  ]);
  return row ?? fail("ORDER_NOT_FOUND", "Order not found");
}
export async function lockOrder(q: Q, storeId: string, id: string) {
  return (
    (await one(q, "SELECT * FROM orders WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])) ??
    fail("ORDER_NOT_FOUND", "Order not found")
  );
}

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
      { number: o.number, carrier: input.carrier, tracking: input.trackingNumber, trackingUrl: input.trackingUrl },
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
      `UPDATE shipments SET status=COALESCE($3,status), carrier=COALESCE($4,carrier), tracking_number=COALESCE($5,tracking_number),
      tracking_url=COALESCE($6,tracking_url), updated_at=now() WHERE store_id=$1 AND order_id=$2`,
      [storeId, orderId, patch.status ?? null, patch.carrier ?? null, patch.trackingNumber ?? null, patch.trackingUrl ?? null],
    );
    if (patch.trackingNumber) await c.query("UPDATE orders SET tracking_number=$2 WHERE id=$1", [orderId, patch.trackingNumber]);
    if (patch.status === "delivered") {
      await c.query("UPDATE orders SET fulfillment_status='delivered' WHERE id=$1", [orderId]);
      await enqueue(c, storeId, o.email, "order_delivered", { number: o.number }, `delivered:${orderId}`);
    }
    await audit(c, storeId, actor, "shipment.updated", orderId, patch);
    const order = await getOrder(c, storeId, orderId, null);
    if (patch.status === "delivered") await emit(c, storeId, "order.delivered", { order }, `order.delivered:${orderId}`);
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
    return getOrder(c, storeId, orderId, null);
  });
}
