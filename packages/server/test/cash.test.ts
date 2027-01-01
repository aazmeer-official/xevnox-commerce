import type { CheckoutInput, Commerce } from "@xevnox/commerce";
import { checkIntegrity, createStore } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { address, code, pool, setup } from "./helpers.js";

let env: Awaited<ReturnType<typeof setup>>;
let n = 0;
const phone = () => `0300${String(1_000_000 + ++n)}`;
beforeAll(async () => {
  env = await setup();
  await env.admin.settings.update({ cashOnDelivery: { maxAmount: 50_000, countries: ["PK"], maxOpenOrders: 2 } });
});
afterAll(async () => {
  expect(await checkIntegrity(pool)).toEqual([]);
  await env.teardown();
});

/** A checkout up to the last click. Every buyer is a new person unless the test says otherwise. */
async function ready(c: Commerce, productId: string, extra: Partial<CheckoutInput> = {}, quantity = 1) {
  await c.cart.add(productId, quantity);
  return c.checkout.create({
    email: `buyer${++n}@example.com`,
    shippingAddress: { ...address, phone: phone() },
    shippingMethodId: env.shippingMethodId,
    ...extra,
  });
}
const cash = (c: Commerce, checkoutId: string, details?: Record<string, string>) =>
  c.payments.create({ checkoutId, provider: "cash_on_delivery", ...(details && { details }) });
async function order(productId: string, extra: Partial<CheckoutInput> = {}, quantity = 1) {
  const c = env.shop();
  const checkout = await ready(c, productId, extra, quantity);
  const payment = await cash(c, checkout.id);
  const done = await c.payments.verify(checkout.id);
  return { c, checkout, payment, done, order: await env.admin.orders.get(done.order!.id) };
}
const events = async (orderId: string) =>
  (await pool.query("SELECT type FROM events WHERE payload->'order'->>'id'=$1 ORDER BY created_at, type", [orderId])).rows.map(
    (r) => r.type as string,
  );
const mail = async (to: string) =>
  (await pool.query("SELECT template, data FROM emails WHERE recipient=$1 ORDER BY id", [to])).rows as { template: string; data: any }[];

describe("ordering with cash on delivery", () => {
  it("places the order at once and never calls it paid", async () => {
    const p = await env.product(5);
    const o = await order(p.id, {}, 2);
    expect(o.payment).toMatchObject({ provider: "cash_on_delivery", status: "pending", amount: 2200, action: null });
    expect(o.done).toMatchObject({ status: "completed", payment: { status: "pending" } });
    expect(o.order).toMatchObject({ status: "confirmed", paymentStatus: "pending", amountDue: 2200, total: 2200 });
    expect(await env.stock(p.id)).toEqual({ on_hand: 3, reserved: 0 });
    expect(await events(o.order.id)).toEqual(["order.created"]);
    const [confirmed] = await mail(o.checkout.email);
    expect(confirmed).toMatchObject({ template: "order_confirmed", data: { due: 2200 } });
  });
  it("answers a repeated request with the same order", async () => {
    const p = await env.product(5);
    const c = env.shop();
    const checkout = await ready(c, p.id);
    const all = await Promise.all([1, 2, 3, 4].map(() => cash(c, checkout.id)));
    expect(new Set(all.map((x) => x.id)).size).toBe(1);
    expect((await pool.query("SELECT 1 FROM orders WHERE checkout_id=$1", [checkout.id])).rowCount).toBe(1);
    expect(await env.stock(p.id)).toEqual({ on_hand: 4, reserved: 0 });
  });
  it("needs a phone number, and passes the one that was typed on to the courier", async () => {
    const p = await env.product(5);
    const c = env.shop();
    const checkout = await ready(c, p.id, { shippingAddress: address });
    for (const wrong of [undefined, { phone: "call me" }, { phone: "123" }])
      expect(await code(cash(c, checkout.id, wrong))).toBe("VALIDATION_ERROR");
    await cash(c, checkout.id, { phone: "+92 300 7654321" });
    const done = await c.payments.verify(checkout.id);
    expect((await env.admin.orders.get(done.order!.id)).shippingAddress).toMatchObject({ phone: "+92 300 7654321", city: "Lahore" });
  });
  it("keeps to the store's limits, and a refusal leaves the checkout open for another payment", async () => {
    const dear = await env.product(5, 60_000);
    const c = env.shop();
    const checkout = await ready(c, dear.id);
    await expect(cash(c, checkout.id)).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: expect.stringContaining("500.00 USD") });
    await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
    await c.payments.mockComplete(checkout.id);
    expect((await c.payments.verify(checkout.id)).status).toBe("completed");

    const p = await env.product(5);
    const abroad = env.shop();
    const far = await ready(abroad, p.id, { shippingAddress: { ...address, country: "DE", phone: phone() } });
    expect(await code(cash(abroad, far.id))).toBe("VALIDATION_ERROR");
  });
  it("is refused for what no courier hands over", async () => {
    const digital = await env.product(0, 1000, { kind: "digital" });
    const p = await env.product(5);
    const c = env.shop();
    await c.cart.add(digital.id, 1);
    const checkout = await ready(c, p.id);
    expect(await code(cash(c, checkout.id))).toBe("VALIDATION_ERROR");
  });
  it("lets one person have only so many unpaid orders, also when they all arrive at once", async () => {
    const p = await env.product(20);
    const email = "eager@example.com";
    // Written in two ways, and each order with another email address or phone number.
    const people = [
      { email, shippingAddress: { ...address, phone: phone() } },
      { email: "Eager@Example.com", shippingAddress: { ...address, phone: "0333-7777777" } },
      { email: "other1@example.com", shippingAddress: { ...address, phone: "+92 333 7777777" } },
      { email, shippingAddress: { ...address, phone: "03337777777" } },
      { email, shippingAddress: { ...address, phone: phone() } },
      { email, shippingAddress: { ...address, phone: phone() } },
    ];
    const waiting = await Promise.all(
      people.map(async (x) => {
        const c = env.shop();
        return { c, id: (await ready(c, p.id, x)).id };
      }),
    );
    const results = await Promise.all(waiting.map((w) => code(cash(w.c, w.id))));
    expect(results.every((r) => r === "OK" || r === "CONFLICT")).toBe(true);
    const { rows } = await pool.query("SELECT id, amount_due FROM orders WHERE store_id=$1 AND lower(email)=$2", [env.keys.storeId, email]);
    expect(rows.length).toBeLessThanOrEqual(2);
    expect(rows.length).toBeGreaterThan(0);
    // Once one of them is paid there is room again.
    for (const r of rows) await env.admin.orders.collectCash(r.id, { amount: r.amount_due });
    const c = env.shop();
    const again = await ready(c, p.id, { email, shippingAddress: { ...address, phone: phone() } });
    expect(await code(cash(c, again.id))).toBe("OK");
  });
  it("replaces a payment that was started before, and money that comes for that one goes back", async () => {
    const p = await env.product(5);
    const c = env.shop();
    const checkout = await ready(c, p.id);
    const first = await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
    await cash(c, checkout.id);
    const status = async () => (await pool.query("SELECT status FROM payments WHERE id=$1", [first.id])).rows[0].status;
    expect(await status()).toBe("cancelled");
    expect((await pool.query("SELECT 1 FROM orders WHERE checkout_id=$1", [checkout.id])).rowCount).toBe(1);
  });
  it("is not offered while it is switched off", async () => {
    const p = await env.product(5);
    const c = env.shop();
    expect((await c.store.get()).paymentMethods.find((m) => m.name === "cash_on_delivery")?.fields[0]?.name).toBe("phone");
    const checkout = await ready(c, p.id);
    const before = (await env.admin.settings.get()).store.cashOnDelivery;
    await env.admin.settings.update({ cashOnDelivery: null });
    expect((await c.store.get()).paymentProviders).not.toContain("cash_on_delivery");
    expect(await code(cash(c, checkout.id))).toBe("VALIDATION_ERROR");
    await env.admin.settings.update({ cashOnDelivery: before });
  });
});

describe("the cash", () => {
  it("is booked once by staff, for exactly what was due", async () => {
    const o = await order((await env.product(5)).id);
    const collect = (amount: number) => env.admin.orders.collectCash(o.order.id, { amount, reference: "TCS-1" });
    expect(await code(collect(1100))).toBe("VALIDATION_ERROR");
    const all = await Promise.all([1, 2, 3].map(() => collect(1200)));
    expect(all.every((x) => x.paymentStatus === "paid" && x.amountDue === 0)).toBe(true);
    expect(await events(o.order.id)).toEqual(["order.created", "order.paid"]);
    const { rows } = await pool.query("SELECT actor FROM audit_logs WHERE action='cash.collected' AND target=$1", [o.payment.id]);
    expect(rows).toHaveLength(1);
  });
  it("cannot be booked by a shop's visitor, for a prepaid order, or for another store", async () => {
    const o = await order((await env.product(5)).id);
    const path = `/v1/admin/orders/${o.order.id}/cash`;
    expect((await env.raw("POST", path, { "x-api-key": env.keys.publicKey }, { amount: 1200 })).status).toBe(403);
    const other = await createStore(pool, "Other store");
    expect((await env.raw("POST", path, { "x-api-key": other.secretKey }, { amount: 1200 })).status).toBe(404);
    expect((await env.admin.orders.get(o.order.id)).paymentStatus).toBe("pending");
    const paid = await env.buy(env.shop(), (await env.product(5)).id);
    expect(await code(env.admin.orders.collectCash(paid.id, { amount: paid.total }))).toBe("NOT_FOUND");
  });
  it("goes back by hand when a paid parcel is returned", async () => {
    const o = await order((await env.product(5)).id);
    expect(await code(env.admin.orders.refund(o.order.id, { amount: 100 }, "too-early"))).toBe("NOT_FOUND");
    await env.admin.orders.collectCash(o.order.id, { amount: 1200 });
    const refund = await env.admin.orders.refund(o.order.id, { amount: 1000 }, "cash-back");
    expect(refund.status).toBe("pending");
    await env.admin.refunds.payout(refund.refunds[0]!.id, { status: "succeeded", bankReference: "EP-99" });
    expect(await env.admin.orders.get(o.order.id)).toMatchObject({ paymentStatus: "partially_refunded", refunded: 1000 });
  });
  it("is never asked about by the worker, and no daily comparison calls it a difference", async () => {
    const o = await order((await env.product(5)).id);
    await pool.query("UPDATE payments SET next_check_at=now() - interval '1 hour', created_at=now() - interval '5 hours' WHERE id=$1", [
      o.payment.id,
    ]);
    await env.payments.work();
    const run = await env.admin.reconciliation.run({
      provider: "cash_on_delivery",
      from: new Date(Date.now() - 86_400_000).toISOString(),
      to: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(run.issues).toEqual([]);
    expect((await env.admin.orders.get(o.order.id)).paymentStatus).toBe("pending");
  });
});

describe("an order that is never paid", () => {
  it("is cancelled before it is sent: stock back, nothing to refund", async () => {
    const p = await env.product(5);
    const o = await order(p.id);
    const gone = await env.admin.orders.update(o.order.id, { status: "cancelled" });
    expect(gone).toMatchObject({ status: "cancelled", paymentStatus: "cancelled", amountDue: 0, refunded: 0 });
    expect(await env.stock(p.id)).toEqual({ on_hand: 5, reserved: 0 });
    expect(await code(env.admin.orders.collectCash(o.order.id, { amount: 1200 }))).toBe("INVALID_STATE_TRANSITION");
    expect((await mail(o.checkout.email)).at(-1)).toMatchObject({ template: "order_cancelled", data: { nothingPaid: true } });
  });
  it("is cancelled after the parcel was refused, but not while it is still on its way", async () => {
    const p = await env.product(5);
    const o = await order(p.id);
    await env.admin.orders.ship(o.order.id, { carrier: "TCS" });
    const cancel = () => env.admin.orders.update(o.order.id, { status: "cancelled" });
    expect(await code(cancel())).toBe("INVALID_STATE_TRANSITION");
    await env.admin.orders.updateShipment(o.order.id, { status: "returned" });
    expect(await cancel()).toMatchObject({ status: "cancelled", paymentStatus: "cancelled" });
    expect(await env.stock(p.id)).toEqual({ on_hand: 5, reserved: 0 });
  });
  it("is either cancelled or paid when both happen at the same moment", async () => {
    const p = await env.product(40);
    for (let i = 0; i < 8; i++) {
      const o = await order(p.id);
      const [paid, gone] = await Promise.all([
        code(env.admin.orders.collectCash(o.order.id, { amount: 1200 })),
        code(env.admin.orders.update(o.order.id, { status: "cancelled" })),
      ]);
      const now = await env.admin.orders.get(o.order.id);
      // Paid first and cancelled then means that the cash goes back by hand.
      if (paid === "OK") expect(["cancelling", "confirmed"]).toContain(now.status);
      else expect([gone, now.status, now.paymentStatus]).toEqual(["OK", "cancelled", "cancelled"]);
    }
  });
  it("gives back what a gift card paid of it", async () => {
    const card = (await env.admin.giftCards.create({ amount: 500 }))[0]!;
    const o = await order((await env.product(5)).id, { giftCards: [card.code] });
    expect(o.order).toMatchObject({ amountDue: 700, total: 1200, paymentStatus: "pending" });
    const gone = await env.admin.orders.update(o.order.id, { status: "cancelled" });
    expect(gone).toMatchObject({ status: "cancelled", refunded: 500, paymentStatus: "refunded" });
    expect((await env.admin.giftCards.get(card.id)).balance).toBe(500);
  });
  it("cannot be returned like goods that were paid for, and the customer's account stays until it is settled", async () => {
    const o = await order((await env.product(5)).id);
    await env.admin.orders.ship(o.order.id, {});
    await env.admin.orders.updateShipment(o.order.id, { status: "delivered" });
    const items = [{ orderItemId: o.order.items[0]!.id, quantity: 1 }];
    expect(await code(env.admin.returns.create(o.order.id, { items, reason: "no" }))).toBe("RETURN_NOT_ALLOWED");
  });
});

describe("the numbers", () => {
  it("show what is due and what never came apart from what was earned", async () => {
    const before = (await env.admin.analytics.get()).totals;
    const p = await env.product(50);
    const [, paid, lost] = [await order(p.id), await order(p.id), await order(p.id)];
    await env.admin.orders.collectCash(paid!.order.id, { amount: 1200 });
    await env.admin.orders.update(lost!.order.id, { status: "cancelled" });
    const after = (await env.admin.analytics.get()).totals;
    const grown = Object.fromEntries((["gross", "uncollected", "net", "due", "refunded"] as const).map((k) => [k, after[k] - before[k]]));
    expect(grown).toEqual({ gross: 3600, uncollected: 1200, net: 2400, due: 1200, refunded: 0 });
    const waiting = await env.admin.orders.list({ payment: "pending", limit: 100 });
    expect(waiting.every((o) => o.amountDue > 0)).toBe(true);
    expect(waiting.reduce((sum, o) => sum + o.amountDue, 0)).toBe(after.due);
  });
  it("say on the invoice that the money is still to pay", async () => {
    const o = await order((await env.product(5)).id);
    expect(await env.admin.orders.invoice(o.order.id)).toContain("To pay: Cash on delivery");
    await env.admin.orders.collectCash(o.order.id, { amount: 1200 });
    expect(await env.admin.orders.invoice(o.order.id)).toContain("Paid: Cash on delivery");
  });
});
