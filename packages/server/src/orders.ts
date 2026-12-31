import { many, one, tx, type Pool, type Q } from "./db.js";
import { enqueue } from "./email.js";
import { fail } from "./errors.js";
import { assertTransition, fulfillmentTransitions, orderTransitions } from "./states.js";

const SELECT = `SELECT o.id, o.number, o.email, o.currency, o.subtotal, o.discount, o.shipping, o.tax, o.total, o.status,
  o.payment_status AS "paymentStatus", o.fulfillment_status AS "fulfillmentStatus", o.tracking_number AS "trackingNumber",
  o.payment_id AS "paymentId", o.shipping_address AS "shippingAddress", o.created_at AS "createdAt",
  (SELECT json_agg(json_build_object('variantId',i.variant_id,'title',i.title,'sku',i.sku,'unitPrice',i.unit_price,'quantity',i.quantity) ORDER BY i.sku)
   FROM order_items i WHERE i.order_id=o.id) AS items FROM orders o`;

export async function listOrders(q: Q, storeId: string, customerId: string | null, limit: number, offset: number) {
  return many(q, `${SELECT} WHERE o.store_id=$1 AND ($2::text IS NULL OR o.customer_id=$2) ORDER BY o.number DESC LIMIT $3 OFFSET $4`,
    [storeId, customerId, limit, offset]);
}
export async function getOrder(q: Q, storeId: string, id: string, customerId: string | null) {
  const row = await one(q, `${SELECT} WHERE o.store_id=$1 AND o.id=$2 AND ($3::text IS NULL OR o.customer_id=$3)`, [storeId, id, customerId]);
  return row ?? fail("ORDER_NOT_FOUND", "Order not found");
}

export async function updateOrder(pool: Pool, storeId: string, id: string,
  patch: { status?: "processing" | "cancelled"; fulfillmentStatus?: "shipped" | "delivered"; trackingNumber?: string }) {
  await tx(pool, async (c) => {
    const o = await one(c, "SELECT * FROM orders WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id]);
    if (!o) fail("ORDER_NOT_FOUND", "Order not found");
    if (patch.status) {
      assertTransition(orderTransitions, o.status, patch.status);
      if (patch.status === "cancelled") {
        if (o.fulfillment_status !== "unfulfilled") fail("INVALID_STATE_TRANSITION", "A shipped order cannot be cancelled");
        const items = await many(c, "SELECT variant_id, quantity FROM order_items WHERE order_id=$1 ORDER BY variant_id", [id]);
        for (const i of items) {
          await c.query("UPDATE variants SET on_hand=on_hand+$3 WHERE store_id=$1 AND id=$2", [storeId, i.variant_id, i.quantity]);
          await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,reference) VALUES ($1,$2,$3,'cancel',$4)",
            [storeId, i.variant_id, i.quantity, id]);
        }
      }
    }
    if (patch.fulfillmentStatus) {
      if ((patch.status ?? o.status) === "cancelled") fail("INVALID_STATE_TRANSITION", "Order is cancelled");
      assertTransition(fulfillmentTransitions, o.fulfillment_status, patch.fulfillmentStatus);
    }
    await c.query("UPDATE orders SET status=COALESCE($2,status), fulfillment_status=COALESCE($3,fulfillment_status), tracking_number=COALESCE($4,tracking_number) WHERE id=$1",
      [id, patch.status ?? null, patch.fulfillmentStatus ?? null, patch.trackingNumber ?? null]);
    const data = { number: o.number, tracking: patch.trackingNumber ?? o.tracking_number };
    if (patch.status === "cancelled") await enqueue(c, storeId, o.email, "order_cancelled", data, `cancelled:${id}`);
    if (patch.fulfillmentStatus) await enqueue(c, storeId, o.email, `order_${patch.fulfillmentStatus}`, data, `${patch.fulfillmentStatus}:${id}`);
    await c.query("INSERT INTO audit_logs (store_id,action,target,data) VALUES ($1,'order.updated',$2,$3)", [storeId, id, patch]);
  });
  return getOrder(pool, storeId, id, null);
}
