import type { Commerce } from "@xevnox/commerce";
import { createAdmin } from "@xevnox/commerce/admin";
import { checkIntegrity, createAdminUser, createStore, deliverDue, type EmailMessage } from "@xevnox/commerce-server";
import { stripeProvider } from "@xevnox/commerce-stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeStripe } from "./fake-stripe.js";
import { address, code, type Env, pool, setup } from "./helpers.js";

const stripe = fakeStripe();
let env: Env;
const inbox: EmailMessage[] = [];
beforeAll(async () => {
  env = await setup({
    providers: [stripeProvider({ secretKey: "sk_test_x", webhookSecret: stripe.webhookSecret, client: stripe.client })],
    email: { send: async (m) => void inbox.push(m) },
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
beforeEach(async () => {
  Object.assign(stripe.state, { refund: { status: "succeeded" }, delayMs: 0 });
  await pool.query("DELETE FROM rate_limits");
});
afterAll(async () => {
  expect(await checkIntegrity(pool)).toEqual([]);
  await env.teardown();
});

const flush = async () => {
  while (await deliverDue(pool, { send: async (m) => void inbox.push(m) }));
};
const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
const card = async (amount: number, extra: object = {}) => (await env.admin.giftCards.create({ amount, ...extra }))[0]!;
const balance = async (id: string) => (await env.admin.giftCards.get(id)).balance;
const ledger = async (id: string) => (await env.admin.giftCards.get(id)).entries.map((e) => [e.kind, e.amount, e.balanceAfter]);
async function fill(price = 1000, stock = 20) {
  const product = await env.product(stock, price);
  const c = env.shop();
  await c.cart.add(product.id);
  return { product, c };
}
const details = (extra: object = {}) => ({
  email: "g@example.com",
  shippingAddress: address,
  shippingMethodId: env.shippingMethodId,
  ...extra,
}); // Shipping is 200.
async function payRest(c: Commerce, checkoutId: string) {
  const p = await c.payments.create({ checkoutId, provider: "mock" });
  if (p.id) await c.payments.mockComplete(checkoutId);
  return c.payments.verify(checkoutId);
}

describe("creating cards", () => {
  it("gives every card its own strong code and stores only its hash", async () => {
    const cards = await env.admin.giftCards.create({ amount: 500, quantity: 50 });
    expect(new Set(cards.map((c) => c.code)).size).toBe(50);
    for (const c of cards) expect(c.code).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){3}$/);
    const dump =
      JSON.stringify(await rows("SELECT * FROM gift_cards")) +
      JSON.stringify(await rows("SELECT * FROM audit_logs")) +
      JSON.stringify(await rows("SELECT * FROM events"));
    expect(cards.some((c) => dump.includes(c.code) || dump.includes(c.code.replaceAll("-", "")))).toBe(false);
  });
  it("emails the code to a recipient and wipes it afterwards", async () => {
    const c = await card(2500, { recipientEmail: "Friend@Example.com", recipientName: "Sana", message: "Happy <b>birthday</b>" });
    await flush();
    const mail = inbox.find((m) => m.to === "friend@example.com")!;
    expect(mail.text).toContain(c.code);
    expect(mail.text).toContain("25.00 USD");
    expect(mail.html).toContain("Happy &#60;b&#62;birthday");
    expect(JSON.stringify(await rows("SELECT data FROM emails WHERE recipient='friend@example.com'"))).toBe('[{"data":{}}]');
  });
  it("checks amounts and dates", async () => {
    for (const bad of [
      { amount: 0 },
      { amount: -5 },
      { amount: 1.5 },
      { amount: 100, quantity: 101 },
      { amount: 100, expiresAt: "2020-01-01T00:00:00Z" },
      { amount: 100, quantity: 2, recipientEmail: "a@example.com" },
    ])
      expect(await code(env.admin.giftCards.create(bad))).toBe("VALIDATION_ERROR");
  });
});

describe("paying", () => {
  it("covers a whole order without any other payment", async () => {
    const g = await card(5000);
    const { c, product } = await fill();
    const quote = await c.cart.quote({
      country: "PK",
      shippingMethodId: env.shippingMethodId,
      giftCards: [g.code.toLowerCase().replaceAll("-", " ")],
    });
    expect(quote).toMatchObject({ total: 1200, amountDue: 0, giftCards: [{ hint: g.hint, balance: 5000, amount: 1200 }] });
    expect(await balance(g.id)).toBe(5000); // Looking costs nothing.
    const checkout = await c.checkout.create(details({ giftCards: [g.code] }));
    expect(checkout).toMatchObject({ total: 1200, amountDue: 0, giftCards: [{ hint: g.hint, amount: 1200 }] });
    expect(await balance(g.id)).toBe(3800);
    expect((await c.payments.create({ checkoutId: checkout.id, provider: "stripe" })).id).toBeNull();
    const order = await env.admin.orders.get((await c.checkout.get(checkout.id)).order!.id);
    expect(order).toMatchObject({
      total: 1200,
      paymentStatus: "paid",
      payments: [{ provider: "gift_card", amount: 1200, status: "succeeded", giftCardHint: g.hint }],
    });
    expect(await env.stock(product.id)).toEqual({ on_hand: 19, reserved: 0 });
    expect(await ledger(g.id)).toEqual([
      ["issue", 5000, 5000],
      ["hold", -1200, 3800],
      ["capture", 0, 3800],
    ]);
  });
  it("is spent in steps until nothing is left, and then refused", async () => {
    const g = await card(3000);
    for (const expected of [1800, 600]) {
      const { c } = await fill();
      const checkout = await c.checkout.create(details({ giftCards: [g.code] }));
      expect((await payRest(c, checkout.id)).status).toBe("completed");
      expect(await balance(g.id)).toBe(expected);
    }
    const { c } = await fill();
    const last = await c.checkout.create(details({ giftCards: [g.code] }));
    expect(last).toMatchObject({ amountDue: 600, giftCards: [{ amount: 600 }] });
    const done = await payRest(c, last.id);
    const order = await env.admin.orders.get(done.order!.id);
    expect(order.payments.map((p) => [p.provider, p.amount])).toEqual([
      ["mock", 600],
      ["gift_card", 600],
    ]);
    expect(await balance(g.id)).toBe(0);
    const next = await fill();
    expect(await code(next.c.checkout.create(details({ giftCards: [g.code] })))).toBe("GIFT_CARD_EMPTY");
  });
  it("combines several cards with a card payment, in the order the customer gave", async () => {
    const [a, b, spare] = [await card(300), await card(400), await card(9000)];
    const { c } = await fill();
    const checkout = await c.checkout.create(details({ giftCards: [a.code, b.code] }));
    expect(checkout.amountDue).toBe(500);
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    expect(stripe.intents.get(pay.providerRef).amount).toBe(500);
    stripe.pay(pay.providerRef);
    await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        stripe.send(env.url, stripe.event("payment_intent.succeeded", stripe.intents.get(pay.providerRef), "evt_mixed")),
      ),
    );
    const order = await env.admin.orders.get((await c.checkout.get(checkout.id)).order!.id);
    expect(order.payments.reduce((n, p) => n + p.amount, 0)).toBe(1200);
    expect([await balance(a.id), await balance(b.id)]).toEqual([0, 0]);
    // A card that is not needed stays untouched.
    const second = await fill(100);
    const small = await second.c.checkout.create(details({ giftCards: [spare.code, (await card(50)).code] }));
    expect(small.giftCards).toHaveLength(1);
    await second.c.checkout.cancel(small.id);
    expect(await balance(spare.id)).toBe(9000);
  });
  it("refuses expired, unknown, blocked, inactive and foreign cards with one answer that reveals nothing", async () => {
    const { c } = await fill();
    const use = (codeText: string) => code(c.checkout.create(details({ giftCards: [codeText] })));
    const expired = await card(500);
    await pool.query("UPDATE gift_cards SET expires_at=now() - interval '1 second' WHERE id=$1", [expired.id]);
    expect(await use(expired.code)).toBe("GIFT_CARD_EXPIRED");
    const blocked = await card(500);
    await env.admin.giftCards.update(blocked.id, { status: "disabled" });
    const inactive = await card(500, { active: false });
    const cancelled = await card(500);
    await env.admin.giftCards.update(cancelled.id, { status: "cancelled" });
    const other = await createStore(pool, "Other");
    const foreign = (await createAdmin({ apiUrl: env.url, secretKey: other.secretKey }).giftCards.create({ amount: 500 }))[0]!;
    for (const g of [blocked.code, inactive.code, cancelled.code, foreign.code, "AAAA-BBBB-CCCC-DDDD"])
      expect(await use(g)).toBe("GIFT_CARD_INVALID");
    // Activation at the till makes it usable.
    await env.admin.giftCards.update(inactive.id, { status: "active" });
    expect(await use(inactive.code)).toBe("OK");
  });
  it("counts the same card once, and limits the number of cards", async () => {
    const g = await card(700);
    const { c } = await fill();
    const checkout = await c.checkout.create(details({ giftCards: [g.code, g.code.toLowerCase()] }));
    expect(checkout.giftCards).toEqual([{ id: g.id, hint: g.hint, amount: 700 }]);
    expect(await code(c.checkout.create(details({ giftCards: Array(6).fill(g.code) })))).toBe("VALIDATION_ERROR");
  });
  it("does not change discounts, tax or free shipping, because it is money and not a coupon", async () => {
    await env.admin.taxes.set({ country: "PK", rateBps: 1000 });
    const g = await card(100_000);
    const { c } = await fill();
    const [without, withCard] = [
      await c.cart.quote({ country: "PK", shippingMethodId: env.shippingMethodId }),
      await c.cart.quote({ country: "PK", shippingMethodId: env.shippingMethodId, giftCards: [g.code] }),
    ];
    const { giftCards: _a, amountDue: dueWithout, ...plain } = without;
    const { giftCards: _b, amountDue: dueWith, ...carded } = withCard;
    expect(carded).toEqual(plain);
    expect([dueWithout, dueWith]).toEqual([1300, 0]);
    await env.admin.taxes.remove({ country: "PK" });
  });
});

describe("many at once", () => {
  it("never spends more than the balance when many checkouts use one card at the same moment", async () => {
    const g = await card(3000);
    const shops = await Promise.all(Array.from({ length: 10 }, () => fill()));
    const results = await Promise.all(
      shops.map(({ c }) =>
        c.checkout.create(details({ giftCards: [g.code] })).then(
          (k) => k.giftCards.reduce((n, x) => n + x.amount, 0),
          (e) => e.code as string,
        ),
      ),
    );
    const spent = results.filter((r): r is number => typeof r === "number");
    // 1200 + 1200 + 600; everybody after that sees an empty card.
    expect(spent.sort((a, b) => b - a)).toEqual([1200, 1200, 600]);
    expect(results.filter((r) => r === "GIFT_CARD_EMPTY")).toHaveLength(7);
    expect(await balance(g.id)).toBe(0);
    await Promise.all(shops.map(({ c }) => c.checkout.current().then((k) => k && c.checkout.cancel(k.id))));
    expect(await balance(g.id)).toBe(3000);
  });
  it("charges once when the same checkout is finished from several places", async () => {
    const g = await card(5000);
    const { c, product } = await fill();
    const checkout = await c.checkout.create(details({ giftCards: [g.code] }));
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => code(c.payments.create({ checkoutId: checkout.id, provider: "mock" }))));
    expect(results.filter((r) => r === "OK").length).toBeGreaterThan(0);
    expect(await balance(g.id)).toBe(3800);
    expect((await rows("SELECT count(*)::int AS n FROM orders WHERE checkout_id=$1", [checkout.id]))[0].n).toBe(1);
    expect(await env.stock(product.id)).toEqual({ on_hand: 19, reserved: 0 });
  });
  it("refunds and payments on the same card at the same moment add up", async () => {
    const g = await card(10_000);
    const first = await fill();
    const order = (await payRest(first.c, (await first.c.checkout.create(details({ giftCards: [g.code] }))).id)).order!; // 8800 left
    const shops = await Promise.all([1, 2, 3].map(() => fill()));
    await Promise.all([
      ...shops.map(({ c }) => c.checkout.create(details({ giftCards: [g.code] }))), // 3 x -1200
      ...[1, 2, 3].map((n) => env.admin.orders.refund(order.id, { amount: 100 }, `mix-${n}`)), // 3 x +100
      env.admin.giftCards.adjust(g.id, { delta: 50, note: "Apology" }, "adjust-1"),
      env.admin.giftCards.adjust(g.id, { delta: 50, note: "Apology" }, "adjust-1"),
    ]);
    expect(await balance(g.id)).toBe(8800 - 3600 + 300 + 50);
  });
});

describe("giving the money back", () => {
  it("returns held amounts when a checkout is cancelled or runs out", async () => {
    const g = await card(2000);
    const { c } = await fill();
    const one = await c.checkout.create(details({ giftCards: [g.code] }));
    await c.checkout.cancel(one.id);
    expect(await balance(g.id)).toBe(2000);
    const two = await c.checkout.create(details({ giftCards: [g.code] }));
    await pool.query("UPDATE checkouts SET expires_at=now() WHERE id=$1", [two.id]);
    await env.payments.expireDue();
    expect(await ledger(g.id)).toEqual([
      ["issue", 2000, 2000],
      ["hold", -1200, 800],
      ["release", 1200, 2000],
      ["hold", -1200, 800],
      ["release", 1200, 2000],
    ]);
  });
  it("splits a refund: the other payment first, then the card, and one request can be sent twice", async () => {
    const g = await card(700);
    const { c } = await fill();
    const order = (await payRest(c, (await c.checkout.create(details({ giftCards: [g.code] }))).id)).order!; // 500 mock + 700 card
    const refund = await env.admin.orders.refund(order.id, { amount: 800 }, "split");
    expect(refund.refunds.map((r) => [r.provider, r.amount, r.status])).toEqual([
      ["mock", 500, "succeeded"],
      ["gift_card", 300, "succeeded"],
    ]);
    expect(await env.admin.orders.refund(order.id, { amount: 800 }, "split")).toEqual(refund);
    expect(await balance(g.id)).toBe(300);
    expect(await env.admin.orders.get(order.id)).toMatchObject({ refunded: 800, paymentStatus: "partially_refunded" });
    // Staff can also choose the payment.
    const cardPayment = (await env.admin.orders.get(order.id)).payments.find((p) => p.provider === "gift_card")!;
    await env.admin.orders.refund(order.id, { amount: 400, paymentId: cardPayment.id }, "rest");
    expect(await balance(g.id)).toBe(700);
    expect(await env.admin.orders.get(order.id)).toMatchObject({ refunded: 1200, paymentStatus: "refunded" });
  });
  it("cancelling an order returns both parts and the stock", async () => {
    const g = await card(700);
    const { c, product } = await fill();
    const order = (await payRest(c, (await c.checkout.create(details({ giftCards: [g.code] }))).id)).order!;
    expect(await env.admin.orders.update(order.id, { status: "cancelled" })).toMatchObject({
      status: "cancelled",
      refunded: 1200,
      paymentStatus: "refunded",
    });
    expect(await balance(g.id)).toBe(700);
    expect((await env.stock(product.id)).on_hand).toBe(20);
  });
  it("keeps the order when only the other payment can be refunded", async () => {
    const g = await card(700);
    const { c, product } = await fill();
    const checkout = await c.checkout.create(details({ giftCards: [g.code] }));
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    stripe.pay(pay.providerRef);
    const order = (await c.payments.verify(checkout.id)).order!;
    stripe.state.refund = { status: "failed" };
    expect(await code(env.admin.orders.update(order.id, { status: "cancelled" }))).toBe("REFUND_FAILED");
    expect(await env.admin.orders.get(order.id)).toMatchObject({ status: "confirmed", refunded: 700, paymentStatus: "partially_refunded" });
    expect((await env.stock(product.id)).on_hand).toBe(19);
    stripe.state.refund = { status: "succeeded" };
    expect(await env.admin.orders.update(order.id, { status: "cancelled" })).toMatchObject({ status: "cancelled", refunded: 1200 });
    expect(await balance(g.id)).toBe(700); // Not returned a second time.
  });
  it("gives an expired card more time and replaces a cancelled one", async () => {
    const buy = async (g: { code: string }) => {
      const { c } = await fill();
      return (await payRest(c, (await c.checkout.create(details({ giftCards: [g.code] }))).id)).order!;
    };
    const old = await card(1200);
    const order = await buy(old);
    await pool.query("UPDATE gift_cards SET expires_at=now() - interval '1 day' WHERE id=$1", [old.id]);
    expect(await env.admin.giftCards.get(old.id)).toMatchObject({ balance: 0, expired: true });
    await env.admin.orders.refund(order.id, { amount: 1200 }, "expired-card");
    const after = await env.admin.giftCards.get(old.id);
    expect(after).toMatchObject({ balance: 1200, expired: false });
    expect(new Date(after.expiresAt!).getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000);

    const gone = await card(1200);
    const second = await buy(gone);
    await env.admin.giftCards.update(gone.id, { status: "cancelled" });
    await env.admin.orders.refund(second.id, { amount: 1200 }, "cancelled-card");
    expect(await balance(gone.id)).toBe(0);
    const [fresh] = await rows("SELECT balance, recipient_email, source FROM gift_cards WHERE note LIKE 'Replaces%'");
    expect(fresh).toEqual({ balance: 1200, recipient_email: "g@example.com", source: "refund" });
  });
  it("a return pays only the rest when its first refund went through in part", async () => {
    const g = await card(500);
    const { c } = await fill(1000);
    const checkout = await c.checkout.create(details({ giftCards: [g.code] })); // 1200, of which 700 are paid with Stripe.
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    stripe.pay(pay.providerRef);
    const order = await env.admin.orders.get((await c.payments.verify(checkout.id)).order!.id);
    await env.admin.orders.ship(order.id);
    await env.admin.orders.updateShipment(order.id, { status: "delivered" });
    const r = await env.admin.returns.create(order.id, { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Too small" });
    await env.admin.returns.decide(r.id, { decision: "approved" });
    await env.admin.returns.receive(r.id);
    stripe.state.refund = { status: "failed" }; // The bank declines its 700. The 300 for the gift card go through.
    expect(await code(env.admin.returns.refund(r.id))).toBe("REFUND_FAILED");
    expect(await balance(g.id)).toBe(300);
    expect(await env.admin.returns.get(r.id)).toMatchObject({ status: "received", suggestedRefund: 700 });
    stripe.state.refund = { status: "succeeded" };
    const done = await env.admin.returns.refund(r.id);
    expect(done).toMatchObject({ refund: { amount: 700, status: "succeeded" }, return: { status: "refunded", refundAmount: 1000 } });
    expect(done.order).toMatchObject({ refunded: 1000, paymentStatus: "partially_refunded" });
    expect(await balance(g.id)).toBe(300);
  });
  it("a late payment takes the card again, or is refunded when the card was spent elsewhere", async () => {
    const late = async (spendFirst: boolean) => {
      const g = await card(700);
      const { c } = await fill();
      const checkout = await c.checkout.create(details({ giftCards: [g.code] }));
      const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
      await c.checkout.cancel(checkout.id);
      if (spendFirst) {
        const other = await fill();
        await payRest(other.c, (await other.c.checkout.create(details({ giftCards: [g.code] }))).id);
      }
      stripe.pay(pay.providerRef);
      await stripe.send(env.url, stripe.event("payment_intent.succeeded", stripe.intents.get(pay.providerRef)));
      return {
        g,
        checkout: await c.checkout.get(checkout.id),
        refunds: await rows("SELECT amount, status FROM refunds WHERE payment_id=$1", [pay.id]),
      };
    };
    const fine = await late(false);
    expect([fine.checkout.status, await balance(fine.g.id), fine.refunds]).toEqual(["completed", 0, []]);
    const spent = await late(true);
    expect([spent.checkout.status, await balance(spent.g.id), spent.refunds]).toEqual([
      "cancelled",
      0,
      [{ amount: 500, status: "succeeded" }],
    ]);
  });
});

describe("changing a checkout", () => {
  it("adds, keeps and removes cards without losing money", async () => {
    const [a, b] = [await card(300), await card(400)];
    const { c } = await fill();
    const checkout = await c.checkout.create(details({ giftCards: [a.code] }));
    expect((await c.checkout.update(checkout.id, { giftCards: [a.code, b.code] })).amountDue).toBe(500);
    expect((await c.checkout.update(checkout.id, { note: "Ring twice" })).giftCards).toHaveLength(2); // Not mentioned means unchanged.
    const only = await c.checkout.update(checkout.id, { giftCards: [b.code] });
    expect(only).toMatchObject({ amountDue: 800, note: "Ring twice", giftCards: [{ amount: 400 }] });
    expect([await balance(a.id), await balance(b.id)]).toEqual([300, 0]);
    // A removed card is not charged when the payment comes late.
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    expect(await code(c.checkout.update(checkout.id, { note: "x" }))).toBe("INVALID_STATE_TRANSITION");
    await c.checkout.cancel(checkout.id);
    stripe.pay(pay.providerRef);
    await stripe.send(env.url, stripe.event("payment_intent.succeeded", stripe.intents.get(pay.providerRef)));
    expect([await balance(a.id), await balance(b.id)]).toEqual([300, 0]);
  });
});

describe("cards as a product", () => {
  async function sold(extra: { withShirt?: boolean } = {}) {
    const product = await env.admin.products.create({
      title: "Gift card",
      slug: `gift-${Math.random().toString(36).slice(2)}`,
      kind: "gift_card",
      status: "active",
      variants: [{ sku: `G-${Math.random()}`, title: "50", price: 5000 }],
    });
    const c = env.shop();
    await c.cart.add(product.id, 2, { recipientEmail: "lucky@example.com", recipientName: "Ali", message: "Enjoy" });
    if (extra.withShirt) await c.cart.add((await env.product(5)).id);
    return { c, product };
  }
  it("sells them without shipping, stock, tax or discount, and emails each code", async () => {
    await env.admin.taxes.set({ country: "PK", rateBps: 1000 });
    await env.admin.discounts.create({ code: "HALF", type: "percent", value: 50 });
    const { c } = await sold();
    expect((await c.cart.get()).requiresShipping).toBe(false);
    expect(await code(c.cart.quote({ couponCode: "HALF" }))).toBe("INVALID_COUPON");
    const checkout = await c.checkout.create({ email: "buyer@example.com" });
    expect(checkout).toMatchObject({ total: 10_000, tax: 0, shipping: 0, requiresShipping: false, shippingAddress: null });
    const order = await env.admin.orders.get((await payRest(c, checkout.id)).order!.id);
    expect(order.fulfillmentStatus).toBe("delivered");
    await flush();
    const codes = inbox
      .filter((m) => m.to === "lucky@example.com")
      .map((m) => m.text.match(/[2-9A-HJ-NP-Z]{4}(?:-[2-9A-HJ-NP-Z]{4}){3}/)![0]);
    expect(new Set(codes).size).toBe(2);
    expect(await env.shop().giftCards.balance(codes[0]!)).toMatchObject({ balance: 5000, status: "active" });
    await env.admin.taxes.remove({ country: "PK" });
  });
  it("cannot be bought with another gift card", async () => {
    const g = await card(50_000);
    const { c } = await sold({ withShirt: true }); // 10000 in cards, 1000 shirt, 200 shipping
    const checkout = await c.checkout.create(details({ giftCards: [g.code] }));
    expect(checkout).toMatchObject({ total: 11_200, amountDue: 10_000 });
    await c.checkout.cancel(checkout.id);
  });
  it("blocks the cards while the order is cancelled, and refuses when one was spent", async () => {
    const { c } = await sold({ withShirt: true });
    const order = (await payRest(c, (await c.checkout.create(details())).id)).order!;
    const ids = (await rows("SELECT id FROM gift_cards WHERE source_order_id=$1", [order.id])).map((r) => r.id as string);
    expect(ids).toHaveLength(2);
    expect(await code(env.admin.orders.refund(order.id, { amount: 11_200 }, "with-cards"))).toBe("CONFLICT");
    expect(await code(env.admin.orders.refund(order.id, { amount: 1200 }, "shirt-only"))).toBe("OK");
    expect((await env.admin.orders.update(order.id, { status: "cancelled" })).status).toBe("cancelled");
    for (const id of ids) expect(await env.admin.giftCards.get(id)).toMatchObject({ status: "cancelled", balance: 0 });

    const again = await sold({ withShirt: true });
    const second = (await payRest(again.c, (await again.c.checkout.create(details())).id)).order!;
    await pool.query(
      "INSERT INTO gift_card_entries (store_id,gift_card_id,kind,amount,reference,actor) SELECT store_id,id,'adjust',-1,'spent','test' FROM gift_cards WHERE source_order_id=$1 LIMIT 1",
      [second.id],
    );
    expect(await code(env.admin.orders.update(second.id, { status: "cancelled" }))).toBe("CONFLICT");
    expect((await env.admin.orders.get(second.id)).status).toBe("confirmed");
  });
});

describe("the ledger", () => {
  it("is the only way to change a balance, and cannot be rewritten", async () => {
    const g = await card(100);
    await expect(pool.query("UPDATE gift_cards SET balance=999999 WHERE id=$1", [g.id])).rejects.toThrow("only through gift_card_entries");
    await expect(pool.query("UPDATE gift_card_entries SET amount=5 WHERE gift_card_id=$1", [g.id])).rejects.toThrow("append-only");
    await expect(pool.query("DELETE FROM gift_card_entries WHERE gift_card_id=$1", [g.id])).rejects.toThrow("append-only");
    const book = (reference: string, amount: number) =>
      pool.query("INSERT INTO gift_card_entries (store_id,gift_card_id,kind,amount,reference,actor) VALUES ($1,$2,'adjust',$3,$4,'test')", [
        env.keys.storeId,
        g.id,
        amount,
        reference,
      ]);
    await expect(book("overdraw", -101)).rejects.toThrow("gift_cards_balance_check");
    await book("once", -40);
    await expect(book("once", -40)).rejects.toThrow("duplicate key");
    expect(await balance(g.id)).toBe(60);
    await expect(pool.query("UPDATE audit_logs SET actor='nobody'")).rejects.toThrow("append-only");
  });
});

describe("managing cards", () => {
  it("adjusts with a reason, replaces a leaked code and finds cards again", async () => {
    const g = await card(1000, { recipientEmail: "lost@example.com" });
    expect(await code(env.admin.giftCards.adjust(g.id, { delta: -1001, note: "Too much" }, "k1"))).toBe("GIFT_CARD_EMPTY");
    await env.admin.giftCards.adjust(g.id, { delta: 250, note: "Late delivery" }, "k2");
    const fresh = await env.admin.giftCards.replaceCode(g.id);
    expect(await code(env.shop().giftCards.balance(g.code))).toBe("GIFT_CARD_INVALID");
    expect((await env.shop().giftCards.balance(fresh.code)).balance).toBe(1250);
    for (const search of [fresh.code, fresh.hint, "lost@"])
      expect((await env.admin.giftCards.list({ search })).map((x) => x.id)).toContain(g.id);
    expect((await env.admin.giftCards.update(g.id, { status: "cancelled" })).balance).toBe(0);
    for (const status of ["active", "disabled"] as const)
      expect(await code(env.admin.giftCards.update(g.id, { status }))).toBe("INVALID_STATE_TRANSITION");
  });
  it("cannot cancel a card in the middle of a checkout", async () => {
    const g = await card(500);
    const { c } = await fill();
    const checkout = await c.checkout.create(details({ giftCards: [g.code] }));
    expect(await code(env.admin.giftCards.update(g.id, { status: "cancelled" }))).toBe("CONFLICT");
    await c.checkout.cancel(checkout.id);
    expect(await code(env.admin.giftCards.update(g.id, { status: "cancelled" }))).toBe("OK");
  });
  it("is allowed for managers and refused for support", async () => {
    const as = async (role: "manager" | "support") => {
      await createAdminUser(pool, env.keys.storeId, `gift-${role}@example.com`, "a-long-test-password", role);
      const { body } = await env.raw(
        "POST",
        "/v1/admin/login",
        {},
        { email: `gift-${role}@example.com`, password: "a-long-test-password" },
      );
      return (method: string, path: string, data?: object) =>
        env.raw(method, path, { "x-admin-token": body.token }, data).then((r) => r.status);
    };
    const [manager, support] = [await as("manager"), await as("support")];
    expect([
      await manager("POST", "/v1/admin/gift-cards", { amount: 5 }),
      await support("POST", "/v1/admin/gift-cards", { amount: 5 }),
    ]).toEqual([200, 403]);
    expect([await manager("GET", "/v1/admin/gift-cards"), await support("GET", "/v1/admin/gift-cards")]).toEqual([200, 200]);
  });
});

describe("customers", () => {
  const signUp = async (email: string) => {
    const c = env.shop();
    await c.auth.register({ email, password: "long-password-1", name: "Card Holder" });
    return c;
  };
  it("save a card, pay without its code and see its history", async () => {
    const c = await signUp("holder@example.com");
    const g = await card(2000);
    await c.customers.giftCards.add(g.code);
    expect(await c.customers.giftCards.list()).toMatchObject([{ id: g.id, balance: 2000, status: "active" }]);
    await c.cart.add((await env.product(5)).id);
    const checkout = await c.checkout.create(details({ giftCardIds: [g.id] }));
    const done = await payRest(c, checkout.id);
    const mine = await c.customers.giftCards.get(g.id);
    expect(mine.entries.map((e) => [e.kind, e.amount, e.orderNumber])).toEqual([
      ["issue", 2000, null],
      ["hold", -1200, done.order!.number],
    ]);
    // Somebody else can neither take, see nor spend it.
    const thief = await signUp("thief@example.com");
    expect(await code(thief.customers.giftCards.add(g.code))).toBe("GIFT_CARD_INVALID");
    expect(await code(thief.customers.giftCards.get(g.id))).toBe("NOT_FOUND");
    await thief.cart.add((await env.product(5)).id);
    expect(await code(thief.checkout.create(details({ giftCardIds: [g.id] })))).toBe("GIFT_CARD_INVALID");
    expect(await code(env.shop().customers.giftCards.list())).toBe("UNAUTHORIZED");
  });
  it("cannot guess codes: wrong tries count even between correct ones", async () => {
    const g = await card(100);
    const c = env.shop();
    let refused = 0;
    for (let i = 0; i < 25; i++) {
      if ((await code(c.giftCards.balance(`AAAA-BBBB-CCCC-${1000 + i}`))) === "RATE_LIMITED") refused++;
      await code(c.giftCards.balance(g.code));
    }
    expect(refused).toBe(5);
    expect(await code(c.giftCards.balance(g.code))).toBe("RATE_LIMITED");
  });
});
