import type pg from "pg";
import { release, reserve, type Line } from "./checkout.js";
import { many, newId, one, sha256, tx, type Pool } from "./db.js";
import { enqueue } from "./email.js";
import { CommerceError, fail } from "./errors.js";
import type { Intent, PaymentProvider, ProviderEvent } from "./providers.js";
import { assertTransition, checkoutTransitions } from "./states.js";

export class Payments {
  private providers: Map<string, PaymentProvider>;
  constructor(private pool: Pool, providers: PaymentProvider[]) {
    this.providers = new Map(providers.map((p) => [p.name, p]));
  }
  provider(name: string): PaymentProvider {
    return this.providers.get(name) ?? fail("VALIDATION_ERROR", `Payment provider "${name}" is not configured`);
  }

  async start(storeId: string, checkoutId: string, token: string, providerName: string) {
    const provider = this.provider(providerName);
    // Commit our row first: its id is the idempotency key, so a retry after a crash cannot create a second charge.
    const payment = await tx(this.pool, async (c) => {
      const co = await one(c, "SELECT * FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3 FOR UPDATE", [storeId, checkoutId, sha256(token)]);
      if (!co) fail("CHECKOUT_NOT_FOUND", "Checkout not found");
      if (co.expires_at <= new Date() || co.status === "expired") fail("CHECKOUT_EXPIRED", "Checkout has expired");
      if (!["pending", "awaiting_payment"].includes(co.status)) fail("INVALID_STATE_TRANSITION", `Checkout is ${co.status}`);
      let p = await one(c, "SELECT * FROM payments WHERE checkout_id=$1 AND status IN ('pending','succeeded')", [checkoutId]);
      if (p && p.provider !== providerName) fail("CONFLICT", "A payment with another provider is already in progress");
      p ??= await one(c, `INSERT INTO payments (id,store_id,checkout_id,provider,amount,currency,status)
        VALUES ($1,$2,$3,$4,$5,$6,'pending') RETURNING *`, [newId("pay"), storeId, checkoutId, providerName, co.total, co.currency]);
      if (co.status === "pending") await c.query("UPDATE checkouts SET status='awaiting_payment' WHERE id=$1", [checkoutId]);
      return p;
    });
    let intent: Intent;
    if (payment.provider_ref) intent = await provider.retrieveIntent(payment.provider_ref);
    else {
      intent = await provider.createIntent({ amount: payment.amount, currency: payment.currency, idempotencyKey: payment.id,
        metadata: { storeId, checkoutId, paymentId: payment.id } });
      await this.pool.query("UPDATE payments SET provider_ref=$2, client_secret=$3 WHERE id=$1", [payment.id, intent.ref, intent.clientSecret]);
    }
    return { id: payment.id as string, provider: providerName, providerRef: intent.ref, clientSecret: intent.clientSecret, status: intent.status };
  }

  /** The only path that turns money into an order. It trusts the provider, never the browser. */
  async settle(providerName: string, ref: string): Promise<void> {
    // Safe to call any number of times: the checkout row lock and one-order-per-checkout make it idempotent.
    const provider = this.provider(providerName);
    const intent = await provider.retrieveIntent(ref);
    const oversold = await tx(this.pool, async (c) => {
      const found = await one(c, "SELECT id, checkout_id, store_id FROM payments WHERE provider=$1 AND provider_ref=$2", [providerName, ref]);
      // Unknown ref: fail so that the provider redelivers (our row may not have the ref saved yet).
      if (!found) fail("NOT_FOUND", "Unknown payment reference");
      const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [found.checkout_id]);
      const pay = await one(c, "SELECT * FROM payments WHERE id=$1 FOR UPDATE", [found.id]);
      if (intent.status !== "succeeded") {
        if ((intent.status === "failed" || intent.status === "cancelled") && pay.status === "pending")
          await c.query("UPDATE payments SET status=$2 WHERE id=$1", [pay.id, intent.status]);
        return false;
      }
      if (intent.amount !== pay.amount || intent.currency !== pay.currency) fail("PAYMENT_FAILED", "Amount mismatch between provider and checkout");
      if (await one(c, "SELECT 1 FROM orders WHERE checkout_id=$1", [co.id])) return false;
      // A refund already started (oversold case): never create an order, just finish the refund.
      if (await one(c, "SELECT 1 FROM refunds WHERE payment_id=$1 AND status<>'failed'", [pay.id])) return true;
      await c.query("UPDATE payments SET status='succeeded' WHERE id=$1", [pay.id]);
      assertTransition(checkoutTransitions, co.status, "completed");

      if (co.status === "expired" || co.status === "cancelled") {
        await c.query("SAVEPOINT late");
        try {
          await reserve(c, co.store_id, co.lines);
        } catch (e) {
          if (!(e instanceof CommerceError && e.code === "INSUFFICIENT_STOCK")) throw e;
          await c.query("ROLLBACK TO SAVEPOINT late");
          return true;
        }
      }
      await this.createOrder(c, co, pay.id);
      return false;
    });
    // Money arrived after the stock was sold to someone else: give it back.
    if (oversold) {
      const pay = await one(this.pool, "SELECT store_id, id, amount FROM payments WHERE provider=$1 AND provider_ref=$2", [providerName, ref]);
      await this.refund(pay.store_id, pay.id, pay.amount, `oversold_${pay.id}`);
    }
  }

  private async createOrder(c: pg.PoolClient, co: any, paymentId: string) {
    const orderId = newId("ord");
    for (const l of [...(co.lines as Line[])].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
      await c.query("UPDATE variants SET on_hand=on_hand-$3, reserved=reserved-$3 WHERE store_id=$1 AND id=$2", [co.store_id, l.variantId, l.quantity]);
      await c.query("INSERT INTO inventory_transactions (store_id,variant_id,delta,reason,reference) VALUES ($1,$2,$3,'sale',$4)",
        [co.store_id, l.variantId, -l.quantity, orderId]);
    }
    await c.query(`INSERT INTO orders (id,store_id,checkout_id,payment_id,customer_id,email,shipping_address,billing_address,currency,subtotal,discount,shipping,tax,total)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [orderId, co.store_id, co.id, paymentId, co.customer_id, co.email, co.shipping_address, co.billing_address, co.currency,
        co.subtotal, co.discount, co.shipping, co.tax, co.total]);
    for (const l of co.lines as Line[]) {
      await c.query("INSERT INTO order_items (id,store_id,order_id,variant_id,title,sku,unit_price,quantity) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        [newId("oi"), co.store_id, orderId, l.variantId, l.title, l.sku, l.unitPrice, l.quantity]);
    }
    const { number } = await one(c, "SELECT number FROM orders WHERE id=$1", [orderId]);
    await enqueue(c, co.store_id, co.email, "order_confirmed", { number, total: co.total, currency: co.currency }, `order:${orderId}`);
    await c.query("UPDATE checkouts SET status='completed' WHERE id=$1", [co.id]);
    await c.query("UPDATE carts SET status='converted' WHERE id=$1", [co.cart_id]);
  }

  /** Cancel the intent first; only release stock once the provider confirms no money can arrive. */
  async close(checkoutId: string, to: "expired" | "cancelled"): Promise<void> {
    const pay = await one(this.pool, "SELECT * FROM payments WHERE checkout_id=$1 AND status='pending' AND provider_ref IS NOT NULL", [checkoutId]);
    if (pay) {
      const status = await this.provider(pay.provider).cancelIntent(pay.provider_ref);
      if (status === "succeeded") return this.settle(pay.provider, pay.provider_ref);
      if (status === "pending") fail("CONFLICT", "Payment is still processing");
    }
    await tx(this.pool, async (c) => {
      const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [checkoutId]);
      if (!co || !["pending", "awaiting_payment"].includes(co.status)) return;
      await c.query("UPDATE payments SET status='cancelled' WHERE checkout_id=$1 AND status='pending'", [checkoutId]);
      await release(c, co, to);
    });
  }

  async expireDue(): Promise<number> {
    const due = await many(this.pool, "SELECT id FROM checkouts WHERE status IN ('pending','awaiting_payment') AND expires_at <= now() LIMIT 100");
    let done = 0;
    for (const { id } of due) {
      try { await this.close(id, "expired"); done++; } catch (e) { console.error("expiry failed", id, (e as Error).message); }
    }
    return done;
  }

  async refund(storeId: string, paymentId: string, amount: number, key: string) {
    const prepared = await tx(this.pool, async (c) => {
      const pay = await one(c, "SELECT * FROM payments WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, paymentId]);
      if (!pay || pay.status !== "succeeded") fail("PAYMENT_FAILED", "Only successful payments can be refunded");
      let refund = await one(c, "SELECT * FROM refunds WHERE store_id=$1 AND idempotency_key=$2", [storeId, key]);
      if (refund && (refund.payment_id !== paymentId || refund.amount !== amount)) fail("CONFLICT", "Idempotency key reused with different input");
      if (!refund) {
        const used = await one(c, "SELECT COALESCE(sum(amount),0)::bigint AS n FROM refunds WHERE payment_id=$1 AND status<>'failed'", [paymentId]);
        if (used.n + amount > pay.amount) fail("VALIDATION_ERROR", "Refund exceeds the remaining amount", { remaining: pay.amount - used.n });
        refund = await one(c, "INSERT INTO refunds (id,store_id,payment_id,amount,idempotency_key,status) VALUES ($1,$2,$3,$4,$5,'pending') RETURNING *",
          [newId("re"), storeId, paymentId, amount, key]);
        await c.query("INSERT INTO audit_logs (store_id,action,target,data) VALUES ($1,'refund.requested',$2,$3)", [storeId, paymentId, { amount }]);
      }
      return { pay, refund };
    });
    const { pay, refund } = prepared;
    if (refund.provider_ref) return { id: refund.id, amount, status: refund.status };
    // If this call throws, the row stays "pending" and a retry with the same key resumes it.
    const result = await this.provider(pay.provider).refund({ ref: pay.provider_ref, amount, idempotencyKey: refund.id });
    await this.pool.query("UPDATE refunds SET provider_ref=$2, status=$3 WHERE id=$1", [refund.id, result.ref, result.status]);
    await this.syncPaymentStatus(paymentId);
    return { id: refund.id, amount, status: result.status };
  }

  private async syncPaymentStatus(paymentId: string) {
    await this.pool.query(`UPDATE orders o SET payment_status = CASE WHEN r.n = 0 THEN 'paid' WHEN r.n >= o.total THEN 'refunded' ELSE 'partially_refunded' END
      FROM (SELECT COALESCE(sum(amount),0) AS n FROM refunds WHERE payment_id=$1 AND status='succeeded') r WHERE o.payment_id=$1`, [paymentId]);
    const done = await many(this.pool, `SELECT r.id, r.amount, r.store_id, p.currency, c.email FROM refunds r
      JOIN payments p ON p.id=r.payment_id JOIN checkouts c ON c.id=p.checkout_id WHERE r.payment_id=$1 AND r.status='succeeded'`, [paymentId]);
    for (const r of done) await enqueue(this.pool, r.store_id, r.email, "refund", { amount: r.amount, currency: r.currency }, `refund:${r.id}`);
  }

  async handleEvent(providerName: string, event: ProviderEvent): Promise<void> {
    if (event.type === "payment.updated") return this.settle(providerName, event.ref);
    // Refund status updates are naturally idempotent; "failed" is terminal.
    const row = await one(this.pool, `UPDATE refunds SET status=$2 WHERE provider_ref=$1 AND status<>'failed' RETURNING payment_id`,
      [event.refund!.ref, event.refund!.status]);
    if (row) await this.syncPaymentStatus(row.payment_id);
  }
}
