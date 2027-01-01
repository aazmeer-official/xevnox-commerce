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

/** Turns a request into a checked range of calendar days, in the store's timezone unless another one is asked for. */
export async function dateRange(q: Q, storeId: string, f: z.infer<typeof analyticsQuery>, now = new Date()) {
  const store = await one(q, "SELECT currency, timezone, low_stock_threshold FROM stores WHERE id=$1", [storeId]);
  const tz = f.timezone ?? store.timezone;
  if (!isTimezone(tz)) fail("VALIDATION_ERROR", "Unknown timezone");
  const to = f.to ?? localDate(now, tz);
  const from = f.from ?? addDays(to, -29);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1) fail("VALIDATION_ERROR", "from must not be after to");
  if (days > 366) fail("VALIDATION_ERROR", "The range can cover at most 366 days");
  return { from, to, tz, currency: store.currency as string, lowStockThreshold: store.low_stock_threshold as number };
}
/** SQL for "this moment is inside the range". Parameters: $2 from, $3 to, $4 timezone. */
export const within = (column: string) =>
  `${column} >= ($2::date::timestamp AT TIME ZONE $4) AND ${column} < (($3::date + 1)::timestamp AT TIME ZONE $4)`;
/** Refunds of payments that never became an order (paid twice or too late) are left out: their payment is not in gross either. */
export const ORDER_REFUNDS = "refunds r JOIN payments p ON p.id=r.payment_id JOIN orders o ON o.id=p.order_id";

/**
 * Definitions, used everywhere:
 *   gross    = totals of orders placed in the range, including tax and shipping. One order per checkout,
 *              so repeated payment events cannot be counted twice. Cancelled orders stay in gross; their refund cancels them out.
 *              An order paid with a gift card counts in full. Selling a gift card is an order too, and so counts when it is sold.
 *   refunded = refunds and lost disputes on orders that were booked in the range, whenever the order itself was placed.
 *   uncollected = cash on delivery that never came, because the parcel was refused or the order cancelled. Booked on the day of the order.
 *   due      = cash on delivery that is still to come. It is part of net, and shown on its own, because nobody has it yet.
 *   net      = gross - refunded - uncollected.
 *   conversion = checkouts started in the range that became an order. What happens before a checkout is not measured.
 * Days are calendar days in the requested timezone (default: the store's own). Both ends of the range are included.
 */
export async function analytics(q: Q, storeId: string, f: z.infer<typeof analyticsQuery>, now = new Date()) {
  const { from, to, tz, currency, lowStockThreshold } = await dateRange(q, storeId, f, now);
  const p = [storeId, from, to, tz];
  const refunds = `SELECT r.amount, r.created_at, r.status FROM ${ORDER_REFUNDS} WHERE r.store_id=$1 AND ${within("r.created_at")}`;
  // One after the other, on purpose: together they would take every connection of the server away from the customers.
  const sales = await one(
    q,
    `SELECT count(*)::int AS orders, COALESCE(sum(total),0)::bigint AS gross, COALESCE(sum(discount),0)::bigint AS discounts, COALESCE(sum(tax),0)::bigint AS tax,
    COALESCE(sum(shipping),0)::bigint AS shipping, COALESCE(sum(amount_due),0)::bigint AS due, COALESCE(sum(uncollected),0)::bigint AS uncollected, count(*) FILTER (WHERE status='cancelled')::int AS cancelled FROM orders WHERE store_id=$1 AND ${within("created_at")}`,
    p,
  );
  const refundRow = await one(
    q,
    `SELECT COALESCE(sum(amount) FILTER (WHERE status='succeeded'),0)::bigint AS amount, count(*) FILTER (WHERE status='succeeded')::int AS count,
    count(*) FILTER (WHERE status='pending')::int AS pending, count(*) FILTER (WHERE status='failed')::int AS failed FROM (${refunds}) x`,
    p,
  );
  const series = await many(
    q,
    `SELECT to_char(d,'YYYY-MM-DD') AS date, COALESCE(o.orders,0)::int AS orders, COALESCE(o.gross,0)::bigint AS gross, COALESCE(r.amount,0)::bigint AS refunded, COALESCE(o.uncollected,0)::bigint AS uncollected
    FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') d
    LEFT JOIN (SELECT (created_at AT TIME ZONE $4)::date AS day, count(*) AS orders, sum(total) AS gross, sum(uncollected) AS uncollected FROM orders WHERE store_id=$1 AND ${within("created_at")} GROUP BY 1) o ON o.day=d::date
    LEFT JOIN (SELECT (created_at AT TIME ZONE $4)::date AS day, sum(amount) AS amount FROM (${refunds}) x WHERE status='succeeded' GROUP BY 1) r ON r.day=d::date ORDER BY d`,
    p,
  );
  const statuses = await many(
    q,
    `SELECT status, payment_status AS "paymentStatus", fulfillment_status AS "fulfillmentStatus", count(*)::int AS count FROM orders WHERE store_id=$1 AND ${within("created_at")} GROUP BY 1,2,3 ORDER BY 4 DESC, 1, 2, 3`,
    p,
  );
  const products = await many(
    q,
    `SELECT i.product_id AS "productId", max(COALESCE(pr.title, i.title)) AS title, sum(i.quantity)::int AS units, sum(i.quantity*i.unit_price - i.discount)::bigint AS revenue
    FROM order_items i JOIN orders o ON o.store_id=i.store_id AND o.id=i.order_id LEFT JOIN products pr ON pr.id=i.product_id
    WHERE i.store_id=$1 AND o.status<>'cancelled' AND ${within("o.created_at")} GROUP BY 1 ORDER BY units DESC, revenue DESC, 1 LIMIT 10`,
    p,
  );
  const categories = await many(
    q,
    `SELECT COALESCE(pr.category,'No category') AS name, sum(i.quantity)::int AS units, sum(i.quantity*i.unit_price - i.discount)::bigint AS revenue FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN products pr ON pr.id=i.product_id
    WHERE i.store_id=$1 AND o.status<>'cancelled' AND ${within("o.created_at")} GROUP BY 1 ORDER BY revenue DESC, 1 LIMIT 10`,
    p,
  );
  const coupons = await many(
    q,
    `SELECT COALESCE(c.code, c.title) AS label, c.automatic, count(*)::int AS orders, sum(d.amount)::bigint AS discount FROM orders o JOIN checkout_discounts d ON d.checkout_id=o.checkout_id JOIN coupons c ON c.id=d.coupon_id
    WHERE o.store_id=$1 AND ${within("o.created_at")} GROUP BY c.id ORDER BY 3 DESC, 1 LIMIT 20`,
    p,
  );
  const methods = await many(
    q,
    `SELECT x.provider AS method, count(*)::int AS payments, sum(x.amount)::bigint AS amount FROM payments x JOIN orders o ON o.id=x.order_id WHERE x.store_id=$1 AND ${within("o.created_at")} AND x.status='succeeded' AND x.amount > 0 GROUP BY 1 ORDER BY 3 DESC, 1`,
    p,
  );
  const funnel = await one(
    q,
    `SELECT count(*)::int AS started, count(*) FILTER (WHERE status<>'pending')::int AS "reachedPayment", count(*) FILTER (WHERE status='completed')::int AS completed FROM checkouts WHERE store_id=$1 AND ${within("created_at")}`,
    p,
  );
  const lowStock = await many(
    q,
    `SELECT v.id AS "variantId", p.title, v.title AS "variantTitle", v.sku, v.on_hand - v.reserved AS available FROM variants v JOIN products p ON p.id=v.product_id
    WHERE v.store_id=$1 AND v.active AND p.status='active' AND p.kind='physical' AND v.on_hand - v.reserved <= $2 ORDER BY 5, 4 LIMIT 50`,
    [storeId, lowStockThreshold],
  );
  const customers = await one(q, `SELECT count(*)::int AS n FROM customers WHERE store_id=$1 AND ${within("created_at")}`, p);
  // A buyer is counted by email, so guests are included. Returning means: bought before this range.
  const buyers = await one(
    q,
    `SELECT count(*)::int AS buyers, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM orders e WHERE e.store_id=$1 AND e.email=b.email AND e.created_at < ($2::date::timestamp AT TIME ZONE $4)))::int AS returning
    FROM (SELECT DISTINCT email FROM orders WHERE store_id=$1 AND ${within("created_at")}) b`,
    p,
  );
  const shipments = await one(
    q,
    `SELECT count(*)::int AS shipped, count(*) FILTER (WHERE s.status='delivered')::int AS delivered, count(*) FILTER (WHERE s.status='returned')::int AS returned,
    round(avg(extract(epoch FROM s.created_at - o.created_at))/3600,1)::float8 AS "hoursToShip", round(avg(extract(epoch FROM s.updated_at - s.created_at)) FILTER (WHERE s.status='delivered')/3600,1)::float8 AS "hoursToDeliver"
    FROM shipments s JOIN orders o ON o.id=s.order_id WHERE s.store_id=$1 AND ${within("s.created_at")}`,
    p,
  );
  const returns = await one(
    q,
    `SELECT count(*)::int AS requested, count(*) FILTER (WHERE status='refunded')::int AS refunded, COALESCE(sum(refund_amount) FILTER (WHERE status='refunded'),0)::bigint AS amount FROM returns WHERE store_id=$1 AND ${within("created_at")}`,
    p,
  );
  const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
  return {
    range: { from, to, timezone: tz },
    currency,
    totals: {
      orders: sales.orders,
      gross: sales.gross,
      refunded: refundRow.amount,
      uncollected: sales.uncollected,
      net: sales.gross - refundRow.amount - sales.uncollected,
      due: sales.due,
      averageOrderValue: sales.orders ? Math.round(sales.gross / sales.orders) : 0,
      discounts: sales.discounts,
      tax: sales.tax,
      shipping: sales.shipping,
      cancelledOrders: sales.cancelled,
      newCustomers: customers.n,
    },
    conversion: { ...funnel, percent: rate(funnel.completed, funnel.started) },
    buyers: { total: buyers.buyers, returning: buyers.returning, returningPercent: rate(buyers.returning, buyers.buyers) },
    series: series.map((s) => ({ ...s, net: s.gross - s.refunded - s.uncollected })),
    orderStatus: statuses,
    bestSellers: products,
    categories,
    coupons,
    paymentMethods: methods,
    refunds: refundRow,
    shipments,
    returns,
    lowStock,
    lowStockThreshold,
  };
}
