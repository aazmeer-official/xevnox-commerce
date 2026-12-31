import { z } from "zod";
import { many, one, type Q } from "./db.js";
import { fail } from "./errors.js";

const day = z.iso.date();
export const analyticsQuery = z.object({ from: day.optional(), to: day.optional(), timezone: z.string().max(64).optional() });
const isTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
export const timezone = z.string().max(64).refine(isTimezone, "Unknown timezone");

/** Calendar date in a timezone, as YYYY-MM-DD. */
export const localDate = (at: Date, timeZone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Definitions, used everywhere:
 *   gross    = totals of orders placed in the range, including tax and shipping. Orders only exist once paid, one per checkout,
 *              so repeated payment events cannot be counted twice. Cancelled orders stay in gross; their refund cancels them out.
 *   refunded = refunds on orders that were created in the range, whenever the order itself was placed.
 *   net      = gross - refunded.
 * Days are calendar days in the requested timezone (default: the store's own). Both ends of the range are included.
 */
export async function analytics(q: Q, storeId: string, f: z.infer<typeof analyticsQuery>, now = new Date()) {
  const store = await one(q, "SELECT currency, timezone, low_stock_threshold FROM stores WHERE id=$1", [storeId]);
  const tz = f.timezone ?? store.timezone;
  if (!isTimezone(tz)) fail("VALIDATION_ERROR", "Unknown timezone");
  const to = f.to ?? localDate(now, tz);
  const from = f.from ?? addDays(to, -29);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1) fail("VALIDATION_ERROR", "from must not be after to");
  if (days > 366) fail("VALIDATION_ERROR", "The range can cover at most 366 days");

  const range = (column: string) =>
    `${column} >= ($2::date::timestamp AT TIME ZONE $4) AND ${column} < (($3::date + 1)::timestamp AT TIME ZONE $4)`;
  const p = [storeId, from, to, tz];
  // Refunds of payments that never became an order (oversold) are left out: their payment is not in gross either.
  const refunds = `SELECT r.amount, r.created_at, r.status FROM refunds r JOIN orders o ON o.store_id=r.store_id AND o.payment_id=r.payment_id WHERE r.store_id=$1 AND ${range("r.created_at")}`;

  const [sales, refundRow, series, statuses, products, coupons, lowStock, customers] = await Promise.all([
    one(
      q,
      `SELECT count(*)::int AS orders, COALESCE(sum(total),0)::bigint AS gross, COALESCE(sum(discount),0)::bigint AS discounts, COALESCE(sum(tax),0)::bigint AS tax,
      COALESCE(sum(shipping),0)::bigint AS shipping, count(*) FILTER (WHERE status='cancelled')::int AS cancelled FROM orders WHERE store_id=$1 AND ${range("created_at")}`,
      p,
    ),
    one(
      q,
      `SELECT COALESCE(sum(amount) FILTER (WHERE status='succeeded'),0)::bigint AS amount, count(*) FILTER (WHERE status='succeeded')::int AS count,
      count(*) FILTER (WHERE status='pending')::int AS pending, count(*) FILTER (WHERE status='failed')::int AS failed FROM (${refunds}) x`,
      p,
    ),
    many(
      q,
      `SELECT to_char(d,'YYYY-MM-DD') AS date, COALESCE(o.orders,0)::int AS orders, COALESCE(o.gross,0)::bigint AS gross, COALESCE(r.amount,0)::bigint AS refunded
      FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') d
      LEFT JOIN (SELECT (created_at AT TIME ZONE $4)::date AS day, count(*) AS orders, sum(total) AS gross FROM orders WHERE store_id=$1 AND ${range("created_at")} GROUP BY 1) o ON o.day=d::date
      LEFT JOIN (SELECT (created_at AT TIME ZONE $4)::date AS day, sum(amount) AS amount FROM (${refunds}) x WHERE status='succeeded' GROUP BY 1) r ON r.day=d::date ORDER BY d`,
      p,
    ),
    many(
      q,
      `SELECT status, payment_status AS "paymentStatus", fulfillment_status AS "fulfillmentStatus", count(*)::int AS count FROM orders WHERE store_id=$1 AND ${range("created_at")} GROUP BY 1,2,3 ORDER BY 4 DESC, 1, 2, 3`,
      p,
    ),
    many(
      q,
      `SELECT v.product_id AS "productId", max(pr.title) AS title, sum(i.quantity)::int AS units, sum(i.quantity*i.unit_price)::bigint AS revenue
      FROM order_items i JOIN orders o ON o.store_id=i.store_id AND o.id=i.order_id JOIN variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products pr ON pr.id=v.product_id
      WHERE i.store_id=$1 AND o.status<>'cancelled' AND ${range("o.created_at")} GROUP BY 1 ORDER BY units DESC, revenue DESC, 1 LIMIT 10`,
      p,
    ),
    many(
      q,
      `SELECT COALESCE(c.code, c.title) AS label, c.automatic, count(*)::int AS orders, sum(o.discount)::bigint AS discount
      FROM orders o JOIN checkouts k ON k.id=o.checkout_id JOIN coupons c ON c.id=k.coupon_id WHERE o.store_id=$1 AND ${range("o.created_at")} GROUP BY c.id ORDER BY 3 DESC, 1 LIMIT 20`,
      p,
    ),
    many(
      q,
      `SELECT v.id AS "variantId", p.title, v.title AS "variantTitle", v.sku, v.on_hand - v.reserved AS available FROM variants v JOIN products p ON p.id=v.product_id
      WHERE v.store_id=$1 AND v.active AND p.status='active' AND v.on_hand - v.reserved <= $2 ORDER BY 5, 4 LIMIT 50`,
      [storeId, store.low_stock_threshold],
    ),
    one(q, `SELECT count(*)::int AS n FROM customers WHERE store_id=$1 AND ${range("created_at")}`, p),
  ]);
  return {
    range: { from, to, timezone: tz },
    currency: store.currency as string,
    totals: {
      orders: sales.orders,
      gross: sales.gross,
      refunded: refundRow.amount,
      net: sales.gross - refundRow.amount,
      averageOrderValue: sales.orders ? Math.round(sales.gross / sales.orders) : 0,
      discounts: sales.discounts,
      tax: sales.tax,
      shipping: sales.shipping,
      cancelledOrders: sales.cancelled,
      newCustomers: customers.n,
    },
    series: series.map((s) => ({ ...s, net: s.gross - s.refunded })),
    orderStatus: statuses,
    bestSellers: products,
    coupons,
    refunds: refundRow,
    lowStock,
    lowStockThreshold: store.low_stock_threshold,
  };
}
