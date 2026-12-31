import type pg from "pg";
import { recordStock } from "./catalog.js";
import { type Line, release, reserve } from "./checkout.js";
import { audit, many, newId, one, type Pool, type Q, sha256, tx } from "./db.js";
import { enqueue } from "./email.js";
import { CommerceError, fail } from "./errors.js";
import { emit } from "./events.js";
import { getOrder, lockOrder } from "./orders.js";
import { FreeProvider, type Intent, type PaymentProvider, type ProviderEvent, type RefundStatus } from "./providers.js";
import { assertTransition, canTransition, checkoutTransitions, orderTransitions, refundTransitions } from "./states.js";

export class Payments {
  private providers: Map<string, PaymentProvider>;
  constructor(
    private pool: Pool,
    providers: PaymentProvider[],
  ) {
    this.providers = new Map([new FreeProvider(pool), ...providers].map((p) => [p.name, p]));
  }
  provider(name: string): PaymentProvider {
    return this.providers.get(name) ?? fail("VALIDATION_ERROR", `Payment provider "${name}" is not configured`);
  }
  /** Names a storefront may offer. "free" is chosen by the server, never by the customer. */
  available(): string[] {
    return [...this.providers.keys()].filter((n) => n !== "free");
  }

  async start(storeId: string, checkoutId: string, token: string, requested: string) {
    // Commit our row first: its id is the idempotency key, so a retry after a crash cannot create a second charge.
    const payment = await tx(this.pool, async (c) => {
      const co = await one(c, "SELECT * FROM checkouts WHERE store_id=$1 AND id=$2 AND token_hash=$3 FOR UPDATE", [
        storeId,
        checkoutId,
        sha256(token),
      ]);
      if (!co) fail("CHECKOUT_NOT_FOUND", "Checkout not found");
      if (co.expires_at <= new Date() || co.status === "expired") fail("CHECKOUT_EXPIRED", "Checkout has expired");
      if (!["pending", "awaiting_payment"].includes(co.status)) fail("INVALID_STATE_TRANSITION", `Checkout is ${co.status}`);
      // A fully discounted checkout has nothing to charge, so it never reaches an external provider.
      const providerName = co.total === 0 ? "free" : requested;
      if (co.total > 0 && requested === "free") fail("VALIDATION_ERROR", 'Payment provider "free" is not configured');
      this.provider(providerName);
      let p = await one(c, "SELECT * FROM payments WHERE checkout_id=$1 AND status IN ('pending','succeeded')", [checkoutId]);
      if (p && p.provider !== providerName) fail("CONFLICT", "A payment with another provider is already in progress");
      p ??= await one(
        c,
        `INSERT INTO payments (id,store_id,checkout_id,provider,amount,currency,status)
        VALUES ($1,$2,$3,$4,$5,$6,'pending') RETURNING *`,
        [newId("pay"), storeId, checkoutId, providerName, co.total, co.currency],
      );
      if (co.status === "pending") await c.query("UPDATE checkouts SET status='awaiting_payment' WHERE id=$1", [checkoutId]);
      return p;
    });
    const provider = this.provider(payment.provider);
    let intent: Intent;
    if (payment.provider_ref) intent = await provider.retrieveIntent(payment.provider_ref);
    else {
      intent = await provider.createIntent({
        amount: payment.amount,
        currency: payment.currency,
        idempotencyKey: payment.id,
        metadata: { storeId, checkoutId, paymentId: payment.id },
      });
      await this.pool.query("UPDATE payments SET provider_ref=$2, client_secret=$3 WHERE id=$1", [
        payment.id,
        intent.ref,
        intent.clientSecret,
      ]);
    }
    return {
      id: payment.id as string,
      provider: provider.name,
      providerRef: intent.ref,
      clientSecret: intent.clientSecret,
      status: intent.status,
    };
  }

  /**
   * Brings our records in line with what the payment provider says, and is the only path that turns money into an order.
   * It trusts the provider, never the browser or a webhook body. Safe to call any number of times: the checkout row lock
   * and the one-order-per-checkout constraint make repeats harmless. See docs/architecture/payment-reconciliation.
   */
  async reconcile(providerName: string, ref: string): Promise<void> {
    const provider = this.provider(providerName);
    const intent = await provider.retrieveIntent(ref);
    const oversold = await tx(this.pool, async (c) => {
      const found = await one(c, "SELECT id, checkout_id, store_id FROM payments WHERE provider=$1 AND provider_ref=$2", [
        providerName,
        ref,
      ]);
      // Unknown ref: fail so that the provider redelivers (our row may not have the ref saved yet).
      if (!found) fail("NOT_FOUND", "Unknown payment reference");
      const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [found.checkout_id]);
      const pay = await one(c, "SELECT * FROM payments WHERE id=$1 FOR UPDATE", [found.id]);
      if (intent.status !== "succeeded") {
        if ((intent.status === "failed" || intent.status === "cancelled") && pay.status === "pending")
          await c.query("UPDATE payments SET status=$2 WHERE id=$1", [pay.id, intent.status]);
        return false;
      }
      if (intent.amount !== pay.amount || intent.currency.toLowerCase() !== pay.currency)
        fail("PAYMENT_FAILED", "Amount mismatch between provider and checkout");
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
      const pay = await one(this.pool, "SELECT store_id, id, amount FROM payments WHERE provider=$1 AND provider_ref=$2", [
        providerName,
        ref,
      ]);
      await this.refund(pay.store_id, pay.id, pay.amount, `oversold_${pay.id}`, "system");
    }
  }

  private async createOrder(c: pg.PoolClient, co: any, paymentId: string) {
    const orderId = newId("ord");
    const { number } = await one(c, "UPDATE stores SET order_counter=order_counter+1 WHERE id=$1 RETURNING order_counter AS number", [
      co.store_id,
    ]);
    for (const l of [...(co.lines as Line[])].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
      await c.query("UPDATE variants SET on_hand=on_hand-$3, reserved=reserved-$3 WHERE store_id=$1 AND id=$2", [
        co.store_id,
        l.variantId,
        l.quantity,
      ]);
      await recordStock(c, co.store_id, l.variantId, -l.quantity, "sale", orderId);
    }
    await c.query(
      `INSERT INTO orders (id,store_id,number,checkout_id,payment_id,customer_id,email,shipping_address,billing_address,currency,subtotal,discount,shipping,tax,total,discount_label,shipping_label)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        orderId,
        co.store_id,
        number,
        co.id,
        paymentId,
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
      ],
    );
    for (const l of co.lines as Line[]) {
      await c.query(
        "INSERT INTO order_items (id,store_id,order_id,variant_id,title,sku,unit_price,quantity) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        [newId("oi"), co.store_id, orderId, l.variantId, l.title, l.sku, l.unitPrice, l.quantity],
      );
    }
    await enqueue(c, co.store_id, co.email, "order_confirmed", { number, total: co.total, currency: co.currency }, `order:${orderId}`);
    await c.query("UPDATE checkouts SET status='completed' WHERE id=$1", [co.id]);
    await c.query("UPDATE carts SET status='converted' WHERE id=$1", [co.cart_id]);
    const order = await getOrder(c, co.store_id, orderId, null);
    await emit(c, co.store_id, "order.created", { order }, `order.created:${orderId}`);
    await emit(c, co.store_id, "order.paid", { order }, `order.paid:${orderId}`);
  }

  /** Cancel the intent first; only release stock once the provider confirms no money can arrive. */
  async close(checkoutId: string, to: "expired" | "cancelled"): Promise<void> {
    const pay = await one(this.pool, "SELECT * FROM payments WHERE checkout_id=$1 AND status='pending' AND provider_ref IS NOT NULL", [
      checkoutId,
    ]);
    if (pay) {
      const status = await this.provider(pay.provider).cancelIntent(pay.provider_ref);
      if (status === "succeeded") return this.reconcile(pay.provider, pay.provider_ref);
      if (status === "pending") fail("CONFLICT", "Payment is still processing");
    }
    await tx(this.pool, async (c) => {
      const co = await one(c, "SELECT * FROM checkouts WHERE id=$1 FOR UPDATE", [checkoutId]);
      if (!co || !["pending", "awaiting_payment"].includes(co.status)) return;
      await c.query("UPDATE payments SET status='cancelled' WHERE checkout_id=$1 AND status='pending'", [checkoutId]);
      await release(c, co, to);
    });
  }

  /** Also recovers lost webhooks: closing a checkout whose payment did succeed creates the order. */
  async expireDue(): Promise<number> {
    const due = await many(
      this.pool,
      "SELECT id FROM checkouts WHERE status IN ('pending','awaiting_payment') AND expires_at <= now() ORDER BY expires_at LIMIT 100",
    );
    let done = 0;
    for (const { id } of due) {
      try {
        await this.close(id, "expired");
        done++;
      } catch (e) {
        console.error("expiry failed", id, (e as Error).message);
      }
    }
    return done;
  }

  async refund(storeId: string, paymentId: string, amount: number, key: string, actor = "system") {
    const { pay, refund } = await tx(this.pool, async (c) => {
      const pay = await one(c, "SELECT * FROM payments WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, paymentId]);
      if (pay?.status !== "succeeded") fail("PAYMENT_FAILED", "Only successful payments can be refunded");
      let refund = await one(c, "SELECT * FROM refunds WHERE store_id=$1 AND idempotency_key=$2", [storeId, key]);
      if (refund && (refund.payment_id !== paymentId || refund.amount !== amount))
        fail("CONFLICT", "Idempotency key reused with different input");
      if (!refund) {
        const remaining = await this.remaining(c, pay);
        if (amount > remaining) fail("VALIDATION_ERROR", "Refund exceeds the remaining amount", { remaining });
        refund = await one(
          c,
          "INSERT INTO refunds (id,store_id,payment_id,amount,idempotency_key,status) VALUES ($1,$2,$3,$4,$5,'pending') RETURNING *",
          [newId("re"), storeId, paymentId, amount, key],
        );
        await audit(c, storeId, actor, "refund.requested", paymentId, { amount, refundId: refund.id });
      }
      return { pay, refund };
    });
    if (refund.provider_ref) return { id: refund.id as string, amount, status: refund.status as RefundStatus };
    // If this call throws, the row stays "pending" and a retry with the same key resumes it.
    const result = await this.provider(pay.provider).refund({
      ref: pay.provider_ref,
      amount,
      currency: pay.currency,
      idempotencyKey: refund.id,
    });
    const status = await this.applyRefund(refund.id, result.ref, result.status);
    return { id: refund.id as string, amount, status };
  }
  private async remaining(q: Q, pay: { id: string; amount: number }): Promise<number> {
    return (
      pay.amount -
      (await one(q, "SELECT COALESCE(sum(amount),0)::bigint AS n FROM refunds WHERE payment_id=$1 AND status<>'failed'", [pay.id])).n
    );
  }

  /** The only place a refund changes state. Late, repeated or out-of-order reports are ignored instead of moving it backwards. */
  private async applyRefund(refundId: string, ref: string, status: RefundStatus): Promise<RefundStatus> {
    return tx(this.pool, async (c) => {
      const r = await one(c, "SELECT * FROM refunds WHERE id=$1 FOR UPDATE", [refundId]);
      await c.query("UPDATE refunds SET provider_ref=COALESCE(provider_ref,$2) WHERE id=$1", [refundId, ref]);
      if (r.status === status || !canTransition(refundTransitions, r.status, status)) return r.status;
      await c.query("UPDATE refunds SET status=$2 WHERE id=$1", [refundId, status]);
      await c.query(
        `UPDATE orders o SET payment_status = CASE WHEN r.n = 0 THEN 'paid' WHEN r.n >= o.total THEN 'refunded' ELSE 'partially_refunded' END
        FROM (SELECT COALESCE(sum(amount),0) AS n FROM refunds WHERE payment_id=$1 AND status='succeeded') r WHERE o.payment_id=$1`,
        [r.payment_id],
      );
      await audit(c, r.store_id, "system", `refund.${status}`, r.payment_id, { refundId, amount: r.amount });
      if (status === "succeeded") {
        const p = await one(
          c,
          "SELECT p.currency, k.email, o.id AS order_id FROM payments p JOIN checkouts k ON k.id=p.checkout_id LEFT JOIN orders o ON o.payment_id=p.id WHERE p.id=$1",
          [r.payment_id],
        );
        await enqueue(c, r.store_id, p.email, "refund", { amount: r.amount, currency: p.currency }, `refund:${refundId}`);
        if (p.order_id)
          await emit(
            c,
            r.store_id,
            "order.refunded",
            { refund: { id: refundId, amount: r.amount }, order: await getOrder(c, r.store_id, p.order_id, null) },
            `order.refunded:${refundId}`,
          );
      }
      return status;
    });
  }

  /**
   * Cancels an order and returns its stock. Whatever has not been refunded yet is refunded first:
   * stock never goes back on sale while the store keeps the customer's money. Safe to retry at any point.
   */
  async cancelOrder(storeId: string, orderId: string, actor = "system") {
    const { pay, from } = await tx(this.pool, async (c) => {
      const o = await lockOrder(c, storeId, orderId);
      if (o.fulfillment_status !== "unfulfilled") fail("INVALID_STATE_TRANSITION", "A shipped order cannot be cancelled");
      if (o.status !== "cancelling") {
        assertTransition(orderTransitions, o.status, "cancelling");
        await c.query("UPDATE orders SET status='cancelling' WHERE id=$1", [orderId]);
        await audit(c, storeId, actor, "order.cancelling", orderId, { from: o.status });
      }
      return {
        pay: await one(c, "SELECT * FROM payments WHERE id=$1", [o.payment_id]),
        from: o.status === "processing" ? "processing" : "confirmed",
      };
    });
    // Resume an unfinished cancellation refund, or refund what is left. Each failed refund frees a new key.
    const failed = (await one(this.pool, "SELECT count(*)::int AS n FROM refunds WHERE payment_id=$1 AND status='failed'", [pay.id])).n;
    const key = `cancel_${orderId}_${failed}`;
    const open = await one(this.pool, "SELECT amount FROM refunds WHERE store_id=$1 AND idempotency_key=$2", [storeId, key]);
    const amount = open?.amount ?? (await this.remaining(this.pool, pay));
    if (amount > 0) {
      const refund = await this.refund(storeId, pay.id, amount, key, actor);
      if (refund.status === "failed") {
        await this.pool.query("UPDATE orders SET status=$2 WHERE id=$1 AND status='cancelling'", [orderId, from]);
        fail("REFUND_FAILED", "The refund was declined, so the order was not cancelled");
      }
    }
    return tx(this.pool, async (c) => {
      const o = await lockOrder(c, storeId, orderId);
      if (o.status === "cancelling") {
        const items = await many(c, "SELECT variant_id, quantity FROM order_items WHERE store_id=$1 AND order_id=$2 ORDER BY variant_id", [
          storeId,
          orderId,
        ]);
        for (const i of items) {
          await c.query("UPDATE variants SET on_hand=on_hand+$3 WHERE store_id=$1 AND id=$2", [storeId, i.variant_id, i.quantity]);
          await recordStock(c, storeId, i.variant_id, i.quantity, "cancel", orderId);
        }
        await c.query("UPDATE orders SET status='cancelled' WHERE id=$1", [orderId]);
        await enqueue(c, storeId, o.email, "order_cancelled", { number: o.number }, `cancelled:${orderId}`);
        await audit(c, storeId, actor, "order.cancelled", orderId);
        await emit(c, storeId, "order.cancelled", { order: await getOrder(c, storeId, orderId, null) }, `order.cancelled:${orderId}`);
      }
      return getOrder(c, storeId, orderId, null);
    });
  }

  async handleEvent(providerName: string, event: ProviderEvent): Promise<void> {
    if (event.type === "payment.updated") return this.reconcile(providerName, event.ref);
    const { ref, status, amount, refundId } = event.refund!;
    const payment = await one(this.pool, "SELECT * FROM payments WHERE provider=$1 AND provider_ref=$2", [providerName, event.ref]);
    if (!payment) return; // Not one of ours.
    let row = await one(this.pool, "SELECT id FROM refunds WHERE payment_id=$1 AND (provider_ref=$2 OR id=$3)", [
      payment.id,
      ref,
      refundId ?? null,
    ]);
    // Refund made directly in the provider's dashboard: record it so our totals stay true.
    row ??= await one(
      this.pool,
      `INSERT INTO refunds (id,store_id,payment_id,amount,idempotency_key,status) VALUES ($1,$2,$3,$4,$5,'pending')
      ON CONFLICT (store_id,idempotency_key) DO UPDATE SET amount=refunds.amount RETURNING id`,
      [newId("re"), payment.store_id, payment.id, amount, `external_${ref}`],
    );
    await this.applyRefund(row.id, ref, status);
  }
}
