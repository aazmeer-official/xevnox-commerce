import { z } from "zod";
import { analyticsQuery, dateRange, ORDER_REFUNDS, within } from "./analytics.js";
import { many, type Q } from "./db.js";
import { fail } from "./errors.js";
import { minorDigits } from "./money.js";
import type { Permission } from "./staff.js";

/** kind "money" is an amount in minor units. In CSV it becomes a normal decimal number, so a spreadsheet can add it up. */
interface Column {
  key: string;
  label: string;
  kind?: "money";
}
interface Report {
  title: string;
  /** false when the report shows the situation of this moment instead of a period. */
  dated: boolean;
  /** Needed in addition to analytics:read, when the report names people or single payments. */
  needs?: Permission;
  /** Can be narrowed down to one product or category. */
  filtered?: true;
  columns: Column[];
  sql: string;
}
const money = (key: string, label: string): Column => ({ key, label, kind: "money" });
const text = (key: string, label: string): Column => ({ key, label });
const range = (column: string) => within(column);
const MAX_ROWS = 50_000;
/** $5 is a product's id or slug, $6 a category. Both may be empty. */
const CHOSEN = "($5::text IS NULL OR pr.id=$5 OR pr.slug=$5) AND ($6::text IS NULL OR pr.category IN (SELECT category_tree($1,$6)))";

const REPORTS = {
  sales: {
    title: "Sales by day",
    dated: true,
    columns: [
      text("date", "Date"),
      text("orders", "Orders"),
      money("goods", "Goods"),
      money("discount", "Discounts"),
      money("shipping", "Shipping"),
      money("tax", "Tax"),
      money("gross", "Gross"),
      money("refunded", "Refunded"),
      money("uncollected", "Cash that never came"),
      money("net", "Net"),
    ],
    sql: `SELECT to_char(d,'YYYY-MM-DD') AS date, COALESCE(o.orders,0)::int AS orders, COALESCE(o.goods,0)::bigint AS goods, COALESCE(o.discount,0)::bigint AS discount, COALESCE(o.shipping,0)::bigint AS shipping, COALESCE(o.tax,0)::bigint AS tax,
        COALESCE(o.gross,0)::bigint AS gross, COALESCE(r.amount,0)::bigint AS refunded, COALESCE(o.uncollected,0)::bigint AS uncollected, (COALESCE(o.gross,0) - COALESCE(r.amount,0) - COALESCE(o.uncollected,0))::bigint AS net FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') d
      LEFT JOIN (SELECT (created_at AT TIME ZONE $4)::date AS day, count(*) AS orders, sum(subtotal) AS goods, sum(discount) AS discount, sum(shipping) AS shipping, sum(tax) AS tax, sum(total) AS gross, sum(uncollected) AS uncollected FROM orders WHERE store_id=$1 AND ${range("created_at")} GROUP BY 1) o ON o.day=d::date
      LEFT JOIN (SELECT (r.created_at AT TIME ZONE $4)::date AS day, sum(r.amount) AS amount FROM ${ORDER_REFUNDS} WHERE r.store_id=$1 AND r.status='succeeded' AND ${range("r.created_at")} GROUP BY 1) r ON r.day=d::date ORDER BY d`,
  },
  orders: {
    title: "Orders",
    dated: true,
    needs: "orders:read",
    columns: [
      text("number", "Order"),
      text("placed", "Placed"),
      text("email", "Email"),
      text("status", "Status"),
      text("payment", "Payment"),
      text("fulfilment", "Fulfilment"),
      text("methods", "Paid with"),
      text("country", "Country"),
      money("subtotal", "Goods"),
      money("discount", "Discount"),
      money("shipping", "Shipping"),
      money("tax", "Tax"),
      money("total", "Total"),
      money("due", "Cash still due"),
      money("uncollected", "Cash that never came"),
      money("refunded", "Refunded"),
    ],
    sql: `SELECT o.number, to_char(o.created_at AT TIME ZONE $4,'YYYY-MM-DD HH24:MI') AS placed, o.email, o.status, o.payment_status AS payment, o.fulfillment_status AS fulfilment, (SELECT string_agg(DISTINCT p.provider, ' + ') FROM payments p WHERE p.order_id=o.id) AS methods,
        COALESCE(o.shipping_address->>'country', o.billing_address->>'country') AS country, o.subtotal, o.discount, o.shipping, o.tax, o.total, o.amount_due AS due, o.uncollected, (SELECT COALESCE(sum(r.amount),0)::bigint FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=o.id AND r.status='succeeded') AS refunded
      FROM orders o WHERE o.store_id=$1 AND ${range("o.created_at")} ORDER BY o.number`,
  },
  "product-sales": {
    title: "Sales of a product or category by day",
    dated: true,
    filtered: true,
    columns: [text("date", "Date"), text("units", "Units sold"), text("orders", "Orders"), money("revenue", "Revenue after discounts")],
    sql: `SELECT to_char(d,'YYYY-MM-DD') AS date, COALESCE(s.units,0)::int AS units, COALESCE(s.orders,0)::int AS orders, COALESCE(s.revenue,0)::bigint AS revenue FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') d
      LEFT JOIN (SELECT (o.created_at AT TIME ZONE $4)::date AS day, sum(i.quantity) AS units, count(DISTINCT o.id) AS orders, sum(i.quantity*i.unit_price - i.discount) AS revenue FROM orders o JOIN order_items i ON i.order_id=o.id LEFT JOIN products pr ON pr.id=i.product_id
        WHERE o.store_id=$1 AND o.status<>'cancelled' AND ${range("o.created_at")} AND ${CHOSEN} GROUP BY 1) s ON s.day=d::date ORDER BY d`,
  },
  products: {
    title: "Products",
    dated: true,
    filtered: true,
    columns: [
      text("title", "Product"),
      text("sku", "SKU"),
      text("category", "Category"),
      text("units", "Units sold"),
      text("returned", "Units returned"),
      text("orders", "Orders"),
      money("revenue", "Revenue after discounts"),
    ],
    sql: `SELECT i.title, i.sku, max(pr.category) AS category, sum(i.quantity)::int AS units, count(DISTINCT o.id)::int AS orders, sum(i.quantity*i.unit_price - i.discount)::bigint AS revenue,
        COALESCE(sum((SELECT sum(t.quantity) FROM return_items t JOIN returns r ON r.id=t.return_id WHERE t.order_item_id=i.id AND r.status IN ('received','refunded'))),0)::int AS returned
      FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN products pr ON pr.id=i.product_id WHERE i.store_id=$1 AND o.status<>'cancelled' AND ${range("o.created_at")} AND ${CHOSEN} GROUP BY i.title, i.sku ORDER BY revenue DESC, i.sku`,
  },
  categories: {
    title: "Categories",
    dated: true,
    columns: [
      text("category", "Category"),
      text("units", "Units sold"),
      text("orders", "Orders"),
      money("revenue", "Revenue after discounts"),
    ],
    sql: `SELECT COALESCE(pr.category,'No category') AS category, sum(i.quantity)::int AS units, count(DISTINCT o.id)::int AS orders, sum(i.quantity*i.unit_price - i.discount)::bigint AS revenue FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN products pr ON pr.id=i.product_id
      WHERE i.store_id=$1 AND o.status<>'cancelled' AND ${range("o.created_at")} GROUP BY 1 ORDER BY revenue DESC, 1`,
  },
  customers: {
    title: "Customers",
    dated: true,
    needs: "customers:read",
    columns: [
      text("email", "Email"),
      text("account", "Has account"),
      text("orders", "Orders"),
      money("spent", "Spent"),
      money("refunded", "Refunded"),
      money("net", "Net"),
      text("first", "First order"),
      text("last", "Last order"),
    ],
    sql: `SELECT o.email, CASE WHEN bool_or(o.customer_id IS NOT NULL) THEN 'yes' ELSE 'no' END AS account, count(*)::int AS orders, sum(o.total - o.amount_due - o.uncollected)::bigint AS spent, sum(r.n)::bigint AS refunded, (sum(o.total - o.amount_due - o.uncollected) - sum(r.n))::bigint AS net,
        to_char(min(o.created_at) AT TIME ZONE $4,'YYYY-MM-DD') AS first, to_char(max(o.created_at) AT TIME ZONE $4,'YYYY-MM-DD') AS last
      FROM orders o CROSS JOIN LATERAL (SELECT COALESCE(sum(r.amount),0) AS n FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=o.id AND r.status='succeeded') r WHERE o.store_id=$1 AND ${range("o.created_at")} GROUP BY o.email ORDER BY net DESC, o.email`,
  },
  payments: {
    title: "Payments",
    dated: true,
    needs: "payments:read",
    columns: [
      text("date", "Date"),
      text("method", "Method"),
      text("reference", "Provider reference"),
      text("status", "Status"),
      text("order", "Order"),
      money("amount", "Amount"),
      money("refunded", "Refunded"),
      text("problem", "Problem"),
    ],
    sql: `SELECT to_char(p.created_at AT TIME ZONE $4,'YYYY-MM-DD HH24:MI') AS date, p.provider AS method, CASE WHEN p.gift_card_id IS NULL THEN p.provider_ref ELSE 'card ending ' || g.code_hint END AS reference, p.status, o.number AS "order", p.amount,
        (SELECT COALESCE(sum(r.amount),0)::bigint FROM refunds r WHERE r.payment_id=p.id AND r.status='succeeded') AS refunded, p.failure AS problem FROM payments p LEFT JOIN orders o ON o.id=p.order_id LEFT JOIN gift_cards g ON g.id=p.gift_card_id
      WHERE p.store_id=$1 AND ${range("p.created_at")} ORDER BY p.created_at, p.id`,
  },
  refunds: {
    title: "Refunds",
    dated: true,
    needs: "payments:read",
    columns: [
      text("date", "Date"),
      text("order", "Order"),
      text("method", "Method"),
      text("kind", "Kind"),
      text("status", "Status"),
      money("amount", "Amount"),
      text("reason", "Reason"),
      text("actor", "Made by"),
      text("reference", "Provider reference"),
    ],
    sql: `SELECT to_char(r.created_at AT TIME ZONE $4,'YYYY-MM-DD HH24:MI') AS date, o.number AS "order", p.provider AS method, r.kind, r.status, r.amount, COALESCE(r.reason, r.failure) AS reason, r.actor, r.provider_ref AS reference
      FROM refunds r JOIN payments p ON p.id=r.payment_id LEFT JOIN orders o ON o.id=p.order_id WHERE r.store_id=$1 AND ${range("r.created_at")} ORDER BY r.created_at, r.id`,
  },
  promotions: {
    title: "Promotions",
    dated: true,
    columns: [
      text("promotion", "Promotion"),
      text("kind", "Kind"),
      text("orders", "Orders"),
      money("discount", "Discount given"),
      money("revenue", "Order totals"),
    ],
    sql: `SELECT COALESCE(c.code, c.title) AS promotion, CASE WHEN c.automatic THEN 'automatic' ELSE 'code' END AS kind, count(*)::int AS orders, sum(d.amount)::bigint AS discount, sum(o.total)::bigint AS revenue
      FROM orders o JOIN checkout_discounts d ON d.checkout_id=o.checkout_id JOIN coupons c ON c.id=d.coupon_id WHERE o.store_id=$1 AND ${range("o.created_at")} GROUP BY c.id ORDER BY 3 DESC, 1`,
  },
  shipments: {
    title: "Shipments",
    dated: true,
    needs: "orders:read",
    columns: [
      text("order", "Order"),
      text("carrier", "Carrier"),
      text("tracking", "Tracking number"),
      text("status", "Status"),
      text("ordered", "Ordered"),
      text("shipped", "Shipped"),
      text("hours", "Hours until shipped"),
      text("method", "Shipping method"),
      money("charged", "Shipping charged"),
    ],
    sql: `SELECT o.number AS "order", s.carrier, s.tracking_number AS tracking, s.status, to_char(o.created_at AT TIME ZONE $4,'YYYY-MM-DD HH24:MI') AS ordered, to_char(s.created_at AT TIME ZONE $4,'YYYY-MM-DD HH24:MI') AS shipped,
        round(extract(epoch FROM s.created_at - o.created_at)/3600,1)::float8 AS hours, o.shipping_label AS method, o.shipping AS charged FROM shipments s JOIN orders o ON o.id=s.order_id WHERE s.store_id=$1 AND ${range("s.created_at")} ORDER BY s.created_at, o.number`,
  },
  taxes: {
    title: "Taxes",
    dated: true,
    columns: [
      text("country", "Country"),
      text("region", "Region"),
      text("name", "Tax"),
      text("rate", "Rate %"),
      text("orders", "Orders"),
      money("taxable", "Taxable amount"),
      money("tax", "Tax"),
    ],
    sql: `SELECT COALESCE(o.shipping_address->>'country', o.billing_address->>'country', '') AS country, COALESCE(o.shipping_address->>'region', o.billing_address->>'region', '') AS region, t->>'name' AS name, ((t->>'rateBps')::numeric/100)::float8 AS rate, count(DISTINCT o.id)::int AS orders,
        sum((t->>'taxable')::bigint)::bigint AS taxable, sum((t->>'amount')::bigint)::bigint AS tax FROM orders o, jsonb_array_elements(o.tax_lines) t WHERE o.store_id=$1 AND o.status<>'cancelled' AND ${range("o.created_at")} GROUP BY 1,2,3,4 ORDER BY 1,2,3,4`,
  },
  returns: {
    title: "Returns",
    dated: true,
    needs: "orders:read",
    columns: [
      text("number", "Return"),
      text("date", "Requested"),
      text("order", "Order"),
      text("status", "Status"),
      text("items", "Items"),
      text("reason", "Reason"),
      money("amount", "Refund"),
    ],
    sql: `SELECT r.number, to_char(r.created_at AT TIME ZONE $4,'YYYY-MM-DD') AS date, o.number AS "order", r.status, (SELECT string_agg(t.quantity || ' x ' || i.title, ', ' ORDER BY i.sku) FROM return_items t JOIN order_items i ON i.id=t.order_item_id WHERE t.return_id=r.id) AS items, r.reason, r.refund_amount AS amount
      FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.store_id=$1 AND ${range("r.created_at")} ORDER BY r.number`,
  },
  inventory: {
    title: "Inventory",
    dated: false,
    columns: [
      text("title", "Product"),
      text("variant", "Variant"),
      text("sku", "SKU"),
      text("barcode", "Barcode"),
      text("status", "Status"),
      text("onHand", "In stock"),
      text("reserved", "Reserved"),
      text("available", "Available"),
      text("sold30", "Sold in 30 days"),
      text("daysLeft", "Days until sold out"),
      money("value", "Value at selling price"),
    ],
    sql: `SELECT p.title, v.title AS variant, v.sku, v.barcode, CASE WHEN v.active THEN p.status ELSE 'archived' END AS status, v.on_hand AS "onHand", v.reserved, v.on_hand - v.reserved AS available, s.n AS sold30,
        CASE WHEN s.n > 0 THEN floor((v.on_hand - v.reserved) / (s.n / 30.0))::int END AS "daysLeft", v.on_hand * v.price AS value FROM variants v JOIN products p ON p.id=v.product_id
      CROSS JOIN LATERAL (SELECT COALESCE(sum(i.quantity),0)::int AS n FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.store_id=v.store_id AND i.variant_id=v.id AND o.status<>'cancelled' AND o.created_at > now() - interval '30 days') s
      WHERE v.store_id=$1 AND p.kind='physical' ORDER BY p.title, v.position, v.sku`,
  },
  "gift-cards": {
    title: "Gift cards",
    dated: false,
    needs: "gift_cards:read",
    columns: [
      text("card", "Card ending"),
      text("source", "Origin"),
      text("status", "Status"),
      text("created", "Created"),
      text("expires", "Expires"),
      money("initial", "Initial value"),
      money("spent", "Spent"),
      money("balance", "Balance owed"),
    ],
    sql: `SELECT g.code_hint AS card, g.source, CASE WHEN g.status='active' AND g.expires_at <= now() THEN 'expired' ELSE g.status END AS status, to_char(g.created_at,'YYYY-MM-DD') AS created, to_char(g.expires_at,'YYYY-MM-DD') AS expires, g.initial_amount AS initial,
        (SELECT COALESCE(sum(p.amount),0)::bigint FROM payments p WHERE p.gift_card_id=g.id AND p.status='succeeded') AS spent, g.balance FROM gift_cards g WHERE g.store_id=$1 ORDER BY g.created_at, g.id`,
  },
  reconciliation: {
    title: "Payment differences",
    dated: true,
    needs: "payments:read",
    columns: [
      text("date", "Found"),
      text("provider", "Provider"),
      text("kind", "Kind"),
      text("status", "Status"),
      text("message", "What it means"),
      text("payment", "Our payment"),
      text("reference", "Provider reference"),
      text("ours", "We have"),
      text("theirs", "Provider has"),
      text("note", "Note"),
    ],
    sql: `SELECT to_char(i.created_at AT TIME ZONE $4,'YYYY-MM-DD HH24:MI') AS date, r.provider, i.kind, i.status, i.message, i.payment_id AS payment, i.provider_ref AS reference, i.ours::text AS ours, i.theirs::text AS theirs, i.note
      FROM reconciliation_issues i JOIN reconciliation_runs r ON r.id=i.run_id WHERE i.store_id=$1 AND ${range("i.created_at")} ORDER BY i.created_at, i.id`,
  },
} as const satisfies Record<string, Report>;
export type ReportName = keyof typeof REPORTS;
export const REPORT_NAMES = Object.keys(REPORTS) as [ReportName, ...ReportName[]];
const find = (name: string): Report =>
  Object.hasOwn(REPORTS, name) ? REPORTS[name as ReportName] : fail("NOT_FOUND", `There is no report "${name}"`);
const allowed = (name: string, permissions: readonly Permission[]) => {
  const { needs } = find(name);
  return !needs || permissions.includes(needs);
};
/** The reports somebody may open. */
export const reportList = (permissions: readonly Permission[]) =>
  REPORT_NAMES.filter((name) => allowed(name, permissions)).map((name) => {
    const { title, dated, filtered = false } = find(name);
    return { name, title, dated, filtered };
  });
export function assertMayRead(name: string, permissions: readonly Permission[]) {
  if (!allowed(name, permissions)) fail("FORBIDDEN", `This report also needs the ${find(name).needs} permission`);
}
export const reportQuery = analyticsQuery.extend({
  format: z.enum(["json", "csv"]).default("json"),
  product: z.string().min(1).max(200).optional(),
  category: z.string().min(1).max(100).optional(),
});

/** Quotes what needs quoting, and stops a spreadsheet from running a cell that starts like a formula. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}
export async function report(q: Q, storeId: string, name: string, f: z.infer<typeof reportQuery>) {
  const r = find(name);
  if (!r.filtered && (f.product || f.category)) fail("VALIDATION_ERROR", "This report cannot be narrowed down to a product or category");
  const period = await dateRange(q, storeId, f);
  const params = [
    storeId,
    ...(r.dated ? [period.from, period.to, period.tz] : []),
    ...(r.filtered ? [f.product ?? null, f.category ?? null] : []),
  ];
  const rows = await many(q, `${r.sql} LIMIT ${MAX_ROWS}`, params);
  return {
    name,
    title: r.title,
    currency: period.currency,
    range: r.dated ? { from: period.from, to: period.to, timezone: period.tz } : null,
    columns: r.columns,
    rows,
    complete: rows.length < MAX_ROWS,
  };
}
export function toCsv(data: Awaited<ReturnType<typeof report>>): string {
  const digits = minorDigits(data.currency);
  const lines = [data.columns.map((c) => csvCell(c.kind ? `${c.label} (${data.currency.toUpperCase()})` : c.label)).join(",")];
  for (const row of data.rows)
    lines.push(
      data.columns
        .map((c) => (c.kind && typeof row[c.key] === "number" ? (row[c.key] / 10 ** digits).toFixed(digits) : csvCell(row[c.key])))
        .join(","),
    );
  // The mark at the start makes Excel read names in Urdu and other scripts correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
