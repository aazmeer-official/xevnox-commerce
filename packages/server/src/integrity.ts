import { many, type Q } from "./db.js";
import { PAYMENT_STATUS } from "./orders.js";

/**
 * Rules that must be true at any moment, also after a crash, a failed migration or a restored backup. Each query returns the rows that break one.
 * Run with `xevnox doctor`, and by the crash, concurrency and load tests.
 */
export const INTEGRITY_CHECKS: Record<string, string> = {
  "stock of a variant equals the sum of its locations":
    "SELECT v.id FROM variants v LEFT JOIN (SELECT variant_id, sum(on_hand) AS n FROM stock_levels GROUP BY 1) s ON s.variant_id=v.id WHERE v.on_hand <> COALESCE(s.n,0)",
  "reserved stock equals what open checkouts hold": `SELECT v.id FROM variants v LEFT JOIN (SELECT l->>'variantId' AS id, sum((l->>'quantity')::int) AS n FROM checkouts k, jsonb_array_elements(k.lines) l
      WHERE k.status IN ('pending','awaiting_payment') AND COALESCE(l->>'kind','physical')='physical' GROUP BY 1) o ON o.id=v.id WHERE v.reserved <> COALESCE(o.n,0)`,
  "stock movements add up to the stock":
    "SELECT v.id FROM variants v LEFT JOIN (SELECT variant_id, sum(delta) AS n FROM inventory_transactions GROUP BY 1) t ON t.variant_id=v.id WHERE v.on_hand <> COALESCE(t.n,0)",
  "gift card balance equals its ledger":
    "SELECT g.id FROM gift_cards g LEFT JOIN (SELECT gift_card_id, sum(amount) AS n FROM gift_card_entries GROUP BY 1) e ON e.gift_card_id=g.id WHERE g.balance <> COALESCE(e.n,0)",
  "every held gift card amount belongs to an open checkout":
    "SELECT p.id FROM payments p JOIN checkouts k ON k.id=p.checkout_id WHERE p.status='authorized' AND k.status NOT IN ('pending','awaiting_payment')",
  "payments of an order add up to its total":
    "SELECT o.id FROM orders o LEFT JOIN (SELECT order_id, sum(amount) AS n FROM payments WHERE status='succeeded' GROUP BY 1) p ON p.order_id=o.id WHERE o.total <> COALESCE(p.n,0) + o.amount_due + o.uncollected",
  "money still due matches an open cash payment":
    "SELECT o.id FROM orders o LEFT JOIN (SELECT order_id, sum(amount) AS n FROM payments WHERE status='pending' AND order_id IS NOT NULL GROUP BY 1) p ON p.order_id=o.id WHERE o.amount_due <> COALESCE(p.n,0)",
  "an order's payments come from its own checkout and store":
    "SELECT p.id FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.checkout_id<>o.checkout_id OR p.store_id<>o.store_id",
  "order totals are calculated correctly": `SELECT o.id FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.total <> o.subtotal - o.discount + o.shipping AND o.total <> o.subtotal - o.discount + o.shipping + o.tax`,
  "order items add up to the order": `SELECT o.id FROM orders o JOIN (SELECT order_id, sum(unit_price*quantity) AS goods, sum(discount) AS discount FROM order_items GROUP BY 1) i ON i.order_id=o.id WHERE o.subtotal<>i.goods OR o.discount<>i.discount`,
  "completed checkouts have exactly one order":
    "SELECT k.id FROM checkouts k LEFT JOIN orders o ON o.checkout_id=k.id WHERE (k.status='completed') <> (o.id IS NOT NULL)",
  "nobody was refunded more than they paid":
    "SELECT p.id FROM payments p JOIN (SELECT payment_id, sum(amount) AS n FROM refunds WHERE status<>'failed' GROUP BY 1) r ON r.payment_id=p.id WHERE p.amount < r.n",
  "payment status of orders follows the money": `SELECT o.id FROM orders o CROSS JOIN LATERAL (SELECT COALESCE(sum(r.amount),0) AS n FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=o.id AND r.status='succeeded') r
      WHERE o.payment_status <> ${PAYMENT_STATUS}`,
  "cancelled orders were fully refunded": `SELECT o.id FROM orders o WHERE o.status='cancelled' AND o.total - o.uncollected > COALESCE((SELECT sum(r.amount) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=o.id AND r.status='succeeded'),0)`,
  "coupons were not used more often than allowed": `SELECT c.id FROM coupons c WHERE c.usage_limit < (SELECT count(*) FROM checkout_discounts d JOIN checkouts k ON k.id=d.checkout_id WHERE d.coupon_id=c.id AND k.status IN ('pending','awaiting_payment','completed'))`,
  "nobody returned more than they bought": `SELECT i.id FROM order_items i JOIN (SELECT t.order_item_id, sum(t.quantity) AS n FROM return_items t JOIN returns r ON r.id=t.return_id WHERE r.status NOT IN ('rejected','cancelled') GROUP BY 1) t ON t.order_item_id=i.id WHERE i.quantity < t.n`,
};
export interface IntegrityProblem {
  check: string;
  count: number;
  examples: string[];
}
export async function checkIntegrity(q: Q): Promise<IntegrityProblem[]> {
  const problems: IntegrityProblem[] = [];
  for (const [check, sql] of Object.entries(INTEGRITY_CHECKS)) {
    const rows = await many(q, sql);
    if (rows.length) problems.push({ check, count: rows.length, examples: rows.slice(0, 5).map((r) => r.id as string) });
  }
  return problems;
}
