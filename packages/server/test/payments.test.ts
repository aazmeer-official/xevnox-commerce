import { formatMoney } from "@xevnox/commerce";
import { checkIntegrity, createAdminUser, formatAmount, renderEmail } from "@xevnox/commerce-server";
import { stripeProvider, toProviderEvent } from "@xevnox/commerce-stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeStripe } from "./fake-stripe.js";
import { address, code, type Env, pool, receiver, setup } from "./helpers.js";

const stripe = fakeStripe();
const adapter = () =>
  stripeProvider({ secretKey: "sk_test_x", webhookSecret: [stripe.webhookSecret, "whsec_the_next_one"], client: stripe.client });
let env: Env;
const logged: string[] = [];
beforeAll(async () => {
  env = await setup({ providers: [adapter()] });
  vi.spyOn(console, "error").mockImplementation((m) => void logged.push(String(m)));
});
beforeEach(() => Object.assign(stripe.state, { refund: { status: "succeeded" }, loseRefundAnswer: false, failCreate: null, delayMs: 0 }));
afterAll(async () => {
  // Whatever happened above, the books have to agree at the end.
  expect(await checkIntegrity(pool)).toEqual([]);
  await env.teardown();
});

const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
const count = async (sql: string, params: unknown[] = []) => Number((await rows(`SELECT count(*) AS n FROM ${sql}`, params))[0].n);
async function open(stock = 5, price = 1000) {
  const product = await env.product(stock, price);
  const c = env.shop();
  await c.cart.add(product.id);
  const checkout = await c.checkout.create({ email: "p@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
  const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
  return { product, c, checkout, pay: { ...pay, id: pay.id! }, intent: stripe.intents.get(pay.providerRef) };
}
async function paid(stock = 5, price = 1000) {
  const o = await open(stock, price);
  stripe.pay(o.pay.providerRef);
  const done = await o.c.payments.verify(o.checkout.id);
  return { ...o, order: await env.admin.orders.get(done.order!.id) };
}
const succeeded = (o: { pay: { providerRef: string } }, id?: string) =>
  stripe.event("payment_intent.succeeded", structuredClone(stripe.intents.get(o.pay.providerRef)), id);
const event = async (id: string) => (await rows("SELECT * FROM payment_events WHERE event_id=$1", [id]))[0];
const due = () => pool.query("UPDATE payment_events SET next_attempt_at=now() WHERE status='received'");

it("payment journey: start, callback, order, duplicate, reconciliation, refund, reconciliation", async () => {
  const period = {
    provider: "stripe",
    from: new Date(Date.now() - 3_600_000).toISOString(),
    to: new Date(Date.now() + 60_000).toISOString(),
  };
  const differences = async (paymentId: string) =>
    (await env.admin.reconciliation.run(period)).issues.filter((i) => i.paymentId === paymentId);
  const o = await open(3, 2500);
  expect(await o.c.checkout.get(o.checkout.id)).toMatchObject({ status: "awaiting_payment", total: 2700, order: null });
  expect(await env.stock(o.product.id)).toEqual({ on_hand: 3, reserved: 1 });
  // The browser comes back from the payment page and says "paid". Only Stripe's answer counts, and Stripe says "not yet".
  expect((await o.c.payments.verify(o.checkout.id)).order).toBeNull();

  stripe.pay(o.pay.providerRef);
  const callback = succeeded(o, "evt_journey");
  expect((await stripe.send(env.url, callback)).status).toBe(200);
  const { order: placed, status } = await o.c.checkout.get(o.checkout.id);
  expect(status).toBe("completed");
  expect(await env.admin.orders.get(placed!.id)).toMatchObject({
    total: 2700,
    status: "confirmed",
    paymentStatus: "paid",
    payments: [{ provider: "stripe", amount: 2700, status: "succeeded" }],
  });
  expect(await env.stock(o.product.id)).toEqual({ on_hand: 2, reserved: 0 });

  expect((await stripe.send(env.url, callback)).status).toBe(200);
  expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(1);
  expect(await count("emails WHERE dedupe_key=$1", [`order:${placed!.id}`])).toBe(1);
  expect(await differences(o.pay.id)).toEqual([]);

  expect(await env.admin.orders.refund(placed!.id, { amount: 1000, reason: "Scratched" }, "journey-1")).toMatchObject({
    status: "succeeded",
  });
  expect(await env.admin.orders.get(placed!.id)).toMatchObject({ refunded: 1000, paymentStatus: "partially_refunded" });
  expect(await env.admin.orders.refund(placed!.id, { amount: 1700 }, "journey-2")).toMatchObject({ status: "succeeded" });
  expect(await env.admin.orders.get(placed!.id)).toMatchObject({ refunded: 2700, paymentStatus: "refunded" });
  expect(await code(env.admin.orders.refund(placed!.id, { amount: 1 }, "journey-3"))).toBe("VALIDATION_ERROR");
  expect([...stripe.refunds.values()].filter((r) => r.payment_intent === o.pay.providerRef).map((r) => r.amount)).toEqual([1000, 1700]);
  expect(await differences(o.pay.id)).toEqual([]);
  // The callback arrives once more, long after the money has gone back. Nothing wakes up again.
  await stripe.send(env.url, callback);
  expect((await env.admin.orders.get(placed!.id)).paymentStatus).toBe("refunded");
  const history = (await env.admin.orders.timeline(placed!.id)).map((e) => e.kind);
  expect(history).toEqual(["order.placed", "refund.requested", "refund.succeeded", "refund.requested", "refund.succeeded"]);
});

describe("incoming webhooks", () => {
  it("handles five identical webhooks at the same moment once", async () => {
    const hook = await receiver();
    await env.admin.webhooks.create({ url: hook.url, events: ["order.created", "order.paid", "payment.succeeded"] });
    const o = await open(3);
    stripe.pay(o.pay.providerRef);
    const e = succeeded(o, "evt_five");
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => stripe.send(env.url, e)));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    // One message, one payment, one order, one movement of stock.
    expect(await event("evt_five")).toMatchObject({ status: "processed", duplicates: 4, payment_id: o.pay.id });
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(1);
    expect(await env.stock(o.product.id)).toEqual({ on_hand: 2, reserved: 0 });
    expect(await count("inventory_transactions WHERE variant_id=$1 AND reason='sale'", [o.product.variants[0]!.id])).toBe(1);
    expect(await rows("SELECT status FROM payments WHERE checkout_id=$1", [o.checkout.id])).toEqual([{ status: "succeeded" }]);
    // One email and one event for each fact, also for the store's own receivers.
    const order = (await rows("SELECT id FROM orders WHERE checkout_id=$1", [o.checkout.id]))[0].id;
    expect(await count("emails WHERE dedupe_key=$1", [`order:${order}`])).toBe(1);
    await env.worker.runOnce();
    await stripe.send(env.url, e);
    await env.worker.runOnce();
    const types = hook.requests
      .map((r) => JSON.parse(r.body))
      .filter((b) => JSON.stringify(b).includes(o.checkout.id) || JSON.stringify(b).includes(order))
      .map((b) => b.type);
    expect(types.sort()).toEqual(["order.created", "order.paid", "payment.succeeded"]);
    hook.close();
  });
  it("creates one order when different messages, the returning customer and the worker all come at once", async () => {
    const o = await open(3);
    stripe.pay(o.pay.providerRef);
    stripe.state.delayMs = 15; // Everybody has asked Stripe before the first one is finished.
    await pool.query("UPDATE payments SET next_check_at=now() WHERE id=$1", [o.pay.id]);
    const messages = [1, 2, 3, 4, 5].map((n) => stripe.send(env.url, succeeded(o, `evt_different_${n}`)));
    const visits = [1, 2, 3, 4, 5].map(() => o.c.payments.verify(o.checkout.id));
    const [answers, seen] = await Promise.all([Promise.all(messages), Promise.all(visits), env.payments.work(), env.payments.work()]);
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const order = (await rows("SELECT id FROM orders WHERE checkout_id=$1", [o.checkout.id])).map((r) => r.id);
    expect(order).toHaveLength(1);
    expect(seen.map((c) => c.order?.id)).toEqual(Array(5).fill(order[0]));
    expect(await count("payment_events WHERE event_id LIKE 'evt_different_%' AND status='processed'")).toBe(5);
    expect(await env.stock(o.product.id)).toEqual({ on_hand: 2, reserved: 0 });
    expect(await count("emails WHERE dedupe_key=$1", [`order:${order[0]}`])).toBe(1);
    expect(await count("events WHERE type='order.created' AND payload->'order'->>'id'=$1", [order[0]])).toBe(1);
    expect([...stripe.refunds.values()].filter((r) => r.payment_intent === o.pay.providerRef)).toEqual([]);
  });
  it("ignores a duplicate that arrives after the server was restarted", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    const e = succeeded(o, "evt_restart");
    expect((await stripe.send(env.url, e)).status).toBe(200);
    const { buildApp } = await import("@xevnox/commerce-server");
    // A new process knows nothing but the database.
    const next = await buildApp({ pool, rateLimitMax: 10_000, strictRateLimitMax: 10_000, providers: [adapter()] });
    const url = await next.app.listen({ port: 0, host: "127.0.0.1" });
    const calls = stripe.state.calls.retrieveIntent;
    expect((await stripe.send(url, e)).status).toBe(200);
    expect(stripe.state.calls.retrieveIntent).toBe(calls);
    expect(await event("evt_restart")).toMatchObject({ status: "processed", duplicates: 1 });
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(1);
    await next.app.close();
  });
  it("refuses a missing, wrong or foreign signature and stores nothing", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    const e = succeeded(o, "evt_forged");
    const before = await count("payment_events");
    expect((await stripe.send(env.url, e, { secret: "whsec_guess" })).status).toBe(401);
    expect(
      (
        await fetch(`${env.url}/webhooks/stripe`, {
          method: "POST",
          body: JSON.stringify(e),
          headers: { "content-type": "application/json" },
        })
      ).status,
    ).toBe(401);
    // A genuine signature on a body that was changed afterwards.
    const signed = stripe.sign(e);
    expect(
      (await fetch(`${env.url}/webhooks/stripe`, { ...signed, body: signed.body.replace('"amount":1200', '"amount":1') })).status,
    ).toBe(401);
    expect(await count("payment_events")).toBe(before);
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
    expect((await stripe.send("http://127.0.0.1:1", e).catch(() => ({ status: 0 }))).status).toBe(0);
  });
  it("refuses live events on a test server", async () => {
    const o = await open();
    expect((await stripe.send(env.url, { ...succeeded(o), livemode: true })).status).toBe(401);
  });
  it("accepts the old and the new secret while it is being rolled", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    expect((await stripe.send(env.url, succeeded(o), { secret: "whsec_the_next_one" })).status).toBe(200);
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
  });
  it("refuses a replay that is older than five minutes, and ignores a fresh copy of an old event", async () => {
    const o = await open();
    const e = succeeded(o, "evt_replay");
    expect((await stripe.send(env.url, e, { timestamp: Math.floor(Date.now() / 1000) - 301 })).status).toBe(401);
    // Recorded before the customer paid and sent again afterwards: the stored id wins, whatever the time says.
    expect((await stripe.send(env.url, e)).status).toBe(200);
    stripe.pay(o.pay.providerRef);
    expect((await stripe.send(env.url, e)).status).toBe(200);
    expect(await event("evt_replay")).toMatchObject({ duplicates: 1 });
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
    // The payment itself is not lost: asking the provider finds it.
    expect((await o.c.payments.verify(o.checkout.id)).status).toBe("completed");
  });
  it.each([
    ["amount", (i: any) => ({ ...i, amount: 1 })],
    ["currency", (i: any) => ({ ...i, currency: "eur" })],
    ["order reference", (i: any) => ({ ...i, metadata: { ...i.metadata, paymentId: "pay_of_somebody_else" } })],
  ])("refuses a signed message with another %s, and tells the store", async (what, change) => {
    await pool.query("UPDATE stores SET alert_email='shop@example.com'");
    const o = await open();
    stripe.pay(o.pay.providerRef);
    const e = { ...succeeded(o, `evt_other_${what[0]}`), data: { object: change(o.intent) } };
    expect((await stripe.send(env.url, e)).status).toBe(200);
    expect(await event(e.id)).toMatchObject({ status: "failed", last_error: expect.stringContaining("different") });
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
    expect(await count("audit_logs WHERE target=$1 AND action='payment.mismatch'", [o.pay.id])).toBe(1);
    expect(
      await count("emails WHERE recipient='shop@example.com' AND template='payment_review' AND data->>'text' LIKE '%' || $1 || '%'", [
        o.pay.id,
      ]),
    ).toBe(1);
    // Nothing tries it again.
    await due();
    await env.payments.work();
    expect((await event(e.id)).attempts).toBe(1);
    await pool.query("UPDATE stores SET alert_email=NULL");
  });
  it.each([
    ["amount", { amount: 5 }],
    ["currency", { currency: "eur" }],
    ["reference", { metadata: { paymentId: "pay_of_somebody_else" } }],
  ])("does not trust the provider's answer either when the %s is different there", async (what, other) => {
    const o = await open();
    Object.assign(stripe.intents.get(o.pay.providerRef), { status: "succeeded", ...other });
    expect(await code(o.c.payments.verify(o.checkout.id))).toBe("PAYMENT_FAILED");
    expect((await o.c.checkout.get(o.checkout.id)).payment).toMatchObject({
      status: "failed",
      failure: `The provider reported a different ${what}`,
    });
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(0);
  });
  it("never lets a message about one payment touch another customer's order", async () => {
    const mine = await open();
    const other = await open();
    stripe.pay(mine.pay.providerRef);
    // The reference of my paid intent, with the id of the other customer's payment.
    const e = { ...succeeded(mine), data: { object: { ...mine.intent, metadata: { ...mine.intent.metadata, paymentId: other.pay.id } } } };
    await stripe.send(env.url, e);
    expect((await other.c.checkout.get(other.checkout.id)).status).toBe("awaiting_payment");
    expect((await rows("SELECT status FROM payments WHERE id=$1", [other.pay.id]))[0].status).toBe("pending");
  });
  it("keeps an unknown transaction aside without answering with an error", async () => {
    const e = stripe.event(
      "payment_intent.succeeded",
      { id: "pi_from_another_system", amount: 10, currency: "usd", metadata: {} },
      "evt_unknown",
    );
    expect((await stripe.send(env.url, e)).status).toBe(200);
    expect(await event("evt_unknown")).toMatchObject({ status: "received", last_error: "Unknown payment reference" });
    for (let i = 0; i < 4; i++) {
      await due();
      await env.payments.work();
    }
    expect(await event("evt_unknown")).toMatchObject({ status: "ignored", attempts: 5 });
  });
  it("tries again later when the provider cannot be reached, and answers 200 because the message is safe", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    const retrieve = stripe.client.paymentIntents.retrieve;
    (stripe.client.paymentIntents as any).retrieve = async () => {
      throw new Error("Stripe is down");
    };
    expect((await stripe.send(env.url, succeeded(o, "evt_down"))).status).toBe(200);
    expect(await event("evt_down")).toMatchObject({ status: "received", attempts: 1, last_error: "Stripe is down" });
    (stripe.client.paymentIntents as any).retrieve = retrieve;
    await due();
    await env.payments.work();
    expect(await event("evt_down")).toMatchObject({ status: "processed", attempts: 2, last_error: null });
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
  });
});

describe("recovering from interruptions", () => {
  it("waits for another change to the same checkout, and then works with the new state instead of the old one", async () => {
    const o = await open(1);
    stripe.pay(o.pay.providerRef);
    const expiry = await pool.connect();
    await expiry.query("BEGIN");
    await expiry.query("UPDATE checkouts SET status='expired' WHERE id=$1", [o.checkout.id]);
    await expiry.query("UPDATE variants SET reserved=reserved-1 WHERE product_id=$1", [o.product.id]);
    const answer = stripe.send(env.url, succeeded(o, "evt_while_expiring"));
    await expect.poll(() => count("pg_stat_activity WHERE wait_event_type='Lock' AND datname=current_database()")).toBeGreaterThan(0);
    await expiry.query("COMMIT");
    expiry.release();
    expect((await answer).status).toBe(200);
    // The goods had just been released. They are taken again, because nobody else has bought them in between.
    expect(await event("evt_while_expiring")).toMatchObject({ status: "processed", attempts: 1 });
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
    expect(await env.stock(o.product.id)).toEqual({ on_hand: 0, reserved: 0 });
  });
  it("rolls everything back when the database transaction fails, and finishes on the next attempt", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    // The last statement of the transaction fails, after stock, order and payment were already written.
    await pool.query(`CREATE FUNCTION test_boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'disk full'; END $$;
      CREATE TRIGGER test_boom BEFORE INSERT ON events FOR EACH ROW WHEN (NEW.type='order.paid') EXECUTE FUNCTION test_boom()`);
    expect((await stripe.send(env.url, succeeded(o, "evt_rollback"))).status).toBe(200);
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(0);
    expect(await env.stock(o.product.id)).toEqual({ on_hand: 5, reserved: 1 });
    expect((await rows("SELECT status FROM payments WHERE id=$1", [o.pay.id]))[0].status).toBe("pending");
    expect(await count("emails WHERE recipient='p@example.com' AND template='order_confirmed' AND data->>'number' IS NULL")).toBe(0);
    await pool.query("DROP TRIGGER test_boom ON events; DROP FUNCTION test_boom()");
    await due();
    await env.payments.work();
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
    expect(await env.stock(o.product.id)).toEqual({ on_hand: 4, reserved: 0 });
  });
  it("continues a message that was stored but never acted on", async () => {
    // Exactly what a crash right after storing the message leaves behind.
    const o = await open();
    stripe.pay(o.pay.providerRef);
    await pool.query(
      "INSERT INTO payment_events (provider,event_id,event,attempts,next_attempt_at) VALUES ('stripe','evt_crash',$1,1,now() - interval '1 second')",
      [
        JSON.stringify({
          id: "evt_crash",
          ref: o.pay.providerRef,
          type: "payment.updated",
          paymentId: o.pay.id,
          amount: 1200,
          currency: "usd",
        }),
      ],
    );
    await Promise.all([1, 2, 3].map(() => env.payments.work())); // Several workers at once.
    expect(await event("evt_crash")).toMatchObject({ status: "processed", attempts: 2 });
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(1);
  });
  it("finds a payment whose webhook never arrived", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    await pool.query("UPDATE payments SET next_check_at=now() WHERE id=$1", [o.pay.id]);
    await env.payments.work();
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
  });
  it("finds a payment again whose reference was never saved", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    await pool.query("UPDATE payments SET provider_ref=NULL, client_secret=NULL WHERE id=$1", [o.pay.id]);
    await stripe.send(env.url, succeeded(o, "evt_lost_ref"));
    expect(await event("evt_lost_ref")).toMatchObject({ status: "processed", payment_id: o.pay.id });
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
  });
  it("continues after a crash between our row and the provider's payment, without a second charge", async () => {
    const product = await env.product(3);
    const c = env.shop();
    await c.cart.add(product.id);
    const checkout = await c.checkout.create({ email: "p@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    stripe.state.failCreate = new Error("socket hang up");
    expect(await code(c.payments.create({ checkoutId: checkout.id, provider: "stripe" }))).toBe("UNAVAILABLE");
    stripe.state.failCreate = null;
    const intents = stripe.intents.size;
    await pool.query("UPDATE payments SET next_check_at=now() WHERE checkout_id=$1", [checkout.id]);
    await env.payments.work();
    const again = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    expect(stripe.intents.size).toBe(intents + 1);
    expect(await count("payments WHERE checkout_id=$1", [checkout.id])).toBe(1);
    stripe.pay(again.providerRef);
    expect((await c.payments.verify(checkout.id)).status).toBe("completed");
  });
});

describe("a provider that does not do its job", () => {
  const failures: [string, Error][] = [
    ["its key is wrong", Object.assign(new Error("Invalid API Key provided: sk_test_***wrong"), { statusCode: 401 })],
    ["it is asked too often", Object.assign(new Error("Too many requests hit the API too quickly"), { statusCode: 429 })],
    ["it does not know a field", Object.assign(new Error("Received unknown parameter: automatic_things"), { statusCode: 400 })],
    ["it cannot be reached", new Error("socket hang up")],
  ];
  /** The customer learns what to do. The reason is for the operator alone. */
  const expectHidden = async (call: Promise<unknown>, error: Error) => {
    const answer = await call.then(
      () => null,
      (e) => e,
    );
    expect(answer).toMatchObject({ code: "UNAVAILABLE", message: expect.stringContaining("choose another way to pay") });
    expect(JSON.stringify(answer) + answer.message).not.toContain(error.message);
    expect(logged.join("\n")).toContain(error.message);
  };
  it.each(failures)("tells the customer to pay in another way and the operator why, when %s", async (_what, error) => {
    const product = await env.product(3);
    const c = env.shop();
    await c.cart.add(product.id);
    const checkout = await c.checkout.create({ email: "p@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    logged.length = 0;
    stripe.state.failCreate = error;
    await expectHidden(c.payments.create({ checkoutId: checkout.id, provider: "stripe" }), error);
    // The same while the customer waits for an answer on the payment page.
    stripe.state.failCreate = null;
    await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    logged.length = 0;
    const { retrieve } = stripe.client.paymentIntents;
    (stripe.client.paymentIntents as any).retrieve = () => Promise.reject(error);
    try {
      await expectHidden(c.payments.verify(checkout.id), error);
    } finally {
      (stripe.client.paymentIntents as any).retrieve = retrieve;
    }
    // Another way to pay still works.
    await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
    await c.payments.mockComplete(checkout.id);
    expect((await c.payments.verify(checkout.id)).status).toBe("completed");
  });
  it("tells staff what the provider said", async () => {
    const { list } = stripe.client.paymentIntents;
    // Stripe answers lists page by page, and fails when the first one is read.
    (stripe.client.paymentIntents as any).list = async function* () {
      yield await Promise.reject(failures[0]![1]);
    };
    try {
      const period = { provider: "stripe", from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date().toISOString() };
      expect(await env.admin.reconciliation.run(period).catch((e) => e)).toMatchObject({
        code: "UNAVAILABLE",
        message: "The payment provider stripe reported a problem: Invalid API Key provided: sk_test_***wrong",
      });
    } finally {
      (stripe.client.paymentIntents as any).list = list;
    }
  });
  it.each(["small", "large"])("says so when the amount is too %s for a card payment", async (limit) => {
    const product = await env.product(3);
    const c = env.shop();
    await c.cart.add(product.id);
    const checkout = await c.checkout.create({ email: "p@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    stripe.state.failCreate = Object.assign(new Error("Not this amount"), { statusCode: 400, code: `amount_too_${limit}` });
    const answer = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" }).catch((e) => e);
    expect(answer).toMatchObject({ code: "VALIDATION_ERROR", message: expect.stringContaining(`too ${limit}`) });
  });
});

describe("one order, several payments", () => {
  it("lets the customer switch to another method", async () => {
    const o = await open();
    const second = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "mock" });
    expect(stripe.intents.get(o.pay.providerRef).status).toBe("canceled");
    await o.c.payments.mockComplete(o.checkout.id);
    const done = await o.c.payments.verify(o.checkout.id);
    expect(done).toMatchObject({ status: "completed", payment: { id: second.id, provider: "mock" } });
    expect(await rows("SELECT provider, status FROM payments WHERE checkout_id=$1 ORDER BY created_at", [o.checkout.id])).toEqual([
      { provider: "stripe", status: "cancelled" },
      { provider: "mock", status: "succeeded" },
    ]);
  });
  it("returns the extra money when a customer pays twice", async () => {
    const o = await open();
    await o.c.payments.create({ checkoutId: o.checkout.id, provider: "mock" });
    await o.c.payments.mockComplete(o.checkout.id);
    const { order } = await o.c.payments.verify(o.checkout.id);
    // The first payment had been given up, but the customer finished it in another tab.
    stripe.pay(o.pay.providerRef);
    await Promise.all([stripe.send(env.url, succeeded(o, "evt_twice_a")), stripe.send(env.url, succeeded(o, "evt_twice_b"))]);
    const refunds = await rows("SELECT amount, status, reason FROM refunds WHERE payment_id=$1", [o.pay.id]);
    expect(refunds).toEqual([{ amount: 1200, status: "succeeded", reason: "Paid twice, or after the checkout had ended" }]);
    // The order was paid with the other payment and is not affected.
    expect(await env.admin.orders.get(order!.id)).toMatchObject({ paymentStatus: "paid", refunded: 0 });
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(1);
  });
  it("refunds a surplus payment later if the refund could not be sent at first", async () => {
    const o = await open(1);
    await o.c.checkout.cancel(o.checkout.id);
    await env.admin.inventory.adjust(o.product.variants[0]!.id, { delta: -1, reason: "sold in the shop" });
    stripe.pay(o.pay.providerRef);
    stripe.state.refund = new Error("connection lost");
    await stripe.send(env.url, succeeded(o));
    expect(await rows("SELECT status FROM refunds WHERE payment_id=$1", [o.pay.id])).toEqual([{ status: "pending" }]);
    stripe.state.refund = { status: "succeeded" };
    await pool.query("UPDATE refunds SET next_check_at=now() WHERE payment_id=$1", [o.pay.id]);
    await env.payments.work();
    expect(await rows("SELECT status FROM refunds WHERE payment_id=$1", [o.pay.id])).toEqual([{ status: "succeeded" }]);
  });
  it("creates the order from a late payment when the goods are still there", async () => {
    const o = await open(1);
    await pool.query("UPDATE checkouts SET expires_at=now() WHERE id=$1", [o.checkout.id]);
    await env.payments.expireDue();
    expect(await env.stock(o.product.id)).toEqual({ on_hand: 1, reserved: 0 });
    stripe.pay(o.pay.providerRef);
    await stripe.send(env.url, succeeded(o));
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
    expect(await env.stock(o.product.id)).toEqual({ on_hand: 0, reserved: 0 });
  });
});

describe("refunds", () => {
  it("never pays back more than was paid, however many requests arrive at once", async () => {
    const { order, pay } = await paid(); // 1200
    stripe.state.delayMs = 20;
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => code(env.admin.payments.refund(order.paymentId!, { amount: 500 }, `race-${n}`))),
    );
    expect(results.filter((r) => r === "OK")).toHaveLength(2);
    expect(results.filter((r) => r === "VALIDATION_ERROR")).toHaveLength(3);
    const booked = [...stripe.refunds.values()].filter((r) => r.payment_intent === pay.providerRef);
    expect(booked.reduce((n, r) => n + r.amount, 0)).toBe(1000);
    expect(await env.admin.orders.get(order.id)).toMatchObject({ refunded: 1000, paymentStatus: "partially_refunded" });
  });
  it("treats the same request sent many times as one refund", async () => {
    const { order, pay } = await paid();
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map(() => env.admin.orders.refund(order.id, { amount: 400, reason: "Damaged" }, "same-key")),
    );
    expect(new Set(results.map((r) => r.refunds[0]!.id)).size).toBe(1);
    expect([...stripe.refunds.values()].filter((r) => r.payment_intent === pay.providerRef)).toHaveLength(1);
    expect(await code(env.admin.orders.refund(order.id, { amount: 401 }, "same-key"))).toBe("CONFLICT");
    const other = await paid();
    expect(await code(env.admin.orders.refund(other.order.id, { amount: 400 }, "same-key"))).toBe("CONFLICT");
  });
  it("partial refunds add up to a full refund and one email each", async () => {
    const { order } = await paid();
    for (const [i, amount] of [200, 300, 700].entries()) await env.admin.orders.refund(order.id, { amount }, `part-${i}`);
    expect(await env.admin.orders.get(order.id)).toMatchObject({ refunded: 1200, paymentStatus: "refunded", status: "confirmed" });
    expect(await code(env.admin.orders.refund(order.id, { amount: 1 }, "part-4"))).toBe("VALIDATION_ERROR");
    const ids = (await rows("SELECT id FROM refunds WHERE payment_id=$1", [order.paymentId])).map((r) => `refund:${r.id}`);
    expect(await count("emails WHERE dedupe_key = ANY($1)", [ids])).toBe(3);
  });
  it("a declined refund changes nothing and is reported", async () => {
    await pool.query("UPDATE stores SET alert_email='shop@example.com'");
    const { order, product } = await paid();
    stripe.state.refund = { status: "failed" };
    const r = await env.admin.orders.refund(order.id, { amount: 1200 }, "declined");
    expect(r.status).toBe("failed");
    expect(await env.admin.orders.get(order.id)).toMatchObject({ refunded: 0, paymentStatus: "paid", status: "confirmed" });
    expect((await env.stock(product.id)).on_hand).toBe(4);
    expect(await count("emails WHERE template='refund_failed' AND recipient='shop@example.com'")).toBe(1);
    expect(await count("emails WHERE template='refund' AND dedupe_key=$1", [`refund:${r.refunds[0]!.id}`])).toBe(0);
    // It does not block the money: another attempt may use it.
    stripe.state.refund = { status: "succeeded" };
    expect((await env.admin.orders.refund(order.id, { amount: 1200 }, "second-try")).status).toBe("succeeded");
    await pool.query("UPDATE stores SET alert_email=NULL");
  });
  it("late messages never move a refund backwards", async () => {
    const state = async (id: string) => (await rows("SELECT status FROM refunds WHERE id=$1", [id]))[0].status;
    const late = (id: string, status: string) => {
      const [r] = [...stripe.refunds.values()].filter((x) => x.metadata?.refundId === id);
      r.status = status;
      return stripe.send(env.url, stripe.event("refund.updated", structuredClone(r)));
    };
    const a = await paid();
    const [done] = (await env.admin.orders.refund(a.order.id, { amount: 400 }, "late-done")).refunds;
    expect((await late(done!.id, "pending")).status).toBe(200);
    expect(await state(done!.id)).toBe("succeeded");
    expect(await count("emails WHERE dedupe_key LIKE $1", [`refund_failed:${done!.id}%`])).toBe(0);
    const b = await paid();
    stripe.state.refund = { status: "failed" };
    const [declined] = (await env.admin.orders.refund(b.order.id, { amount: 400 }, "late-declined")).refunds;
    expect((await late(declined!.id, "succeeded")).status).toBe(200);
    expect(await state(declined!.id)).toBe("failed");
    expect(await env.admin.orders.get(b.order.id)).toMatchObject({ refunded: 0, paymentStatus: "paid" });
    expect(await count("emails WHERE dedupe_key=$1", [`refund:${declined!.id}`])).toBe(0);
  });
  it("reports what Stripe says when it refuses, instead of trying forever", async () => {
    const { order, pay } = await paid();
    stripe.refundOutside(pay.providerRef, 1200); // Somebody was faster in Stripe's dashboard, and its webhook has not arrived yet.
    const r = await env.admin.orders.refund(order.id, { amount: 500 }, "too-late");
    expect(r).toMatchObject({ status: "failed", refunds: [{ failure: expect.stringContaining("greater than unrefunded amount") }] });
  });
  it("a cancelled order waits for a pending refund, and is restocked only when it succeeds", async () => {
    const { order, product } = await paid();
    stripe.state.refund = { status: "pending" };
    expect(await env.admin.orders.update(order.id, { status: "cancelled" })).toMatchObject({
      status: "cancelling",
      refundPending: 1200,
      refunded: 0,
    });
    expect((await env.stock(product.id)).on_hand).toBe(4);
    const [r] = await rows("SELECT * FROM refunds WHERE payment_id=$1", [order.paymentId]);
    stripe.refunds.get(r.provider_ref).status = "succeeded";
    await pool.query("UPDATE refunds SET next_check_at=now() WHERE id=$1", [r.id]);
    await env.payments.work();
    expect(await env.admin.orders.get(order.id)).toMatchObject({ status: "cancelled", paymentStatus: "refunded" });
    expect((await env.stock(product.id)).on_hand).toBe(5);
  });
  it("a cancelled order comes back when its pending refund fails later", async () => {
    const { order, product } = await paid();
    await env.admin.orders.update(order.id, { status: "processing" });
    stripe.state.refund = { status: "pending" };
    await env.admin.orders.update(order.id, { status: "cancelled" });
    const [r] = await rows("SELECT * FROM refunds WHERE payment_id=$1", [order.paymentId]);
    Object.assign(stripe.refunds.get(r.provider_ref), { status: "failed", failure_reason: "expired_or_canceled_card" });
    await stripe.send(env.url, stripe.event("refund.failed", stripe.refunds.get(r.provider_ref)));
    expect(await env.admin.orders.get(order.id)).toMatchObject({ status: "processing", paymentStatus: "paid" });
    expect((await env.stock(product.id)).on_hand).toBe(4);
    expect((await rows("SELECT failure FROM refunds WHERE id=$1", [r.id]))[0].failure).toBe("expired_or_canceled_card");
    stripe.state.refund = { status: "succeeded" };
    expect((await env.admin.orders.update(order.id, { status: "cancelled" })).status).toBe("cancelled");
    expect((await env.stock(product.id)).on_hand).toBe(5);
  });
  it("records a lost dispute as money returned, once", async () => {
    const { order, pay } = await paid();
    const dispute = { id: "dp_1", payment_intent: pay.providerRef, amount: 1200, currency: "usd", status: "needs_response" };
    await stripe.send(env.url, stripe.event("charge.dispute.created", dispute));
    expect((await env.admin.orders.get(order.id)).payments[0]).toMatchObject({ disputeStatus: "open" });
    expect((await env.admin.orders.get(order.id)).refunded).toBe(0);
    for (const id of ["evt_dp_a", "evt_dp_b"])
      await stripe.send(env.url, stripe.event("charge.dispute.closed", { ...dispute, status: "lost" }, id));
    expect(await env.admin.orders.get(order.id)).toMatchObject({
      refunded: 1200,
      paymentStatus: "refunded",
      payments: [{ disputeStatus: "lost" }],
    });
    expect(await rows("SELECT kind, amount, status FROM refunds WHERE payment_id=$1", [order.paymentId])).toEqual([
      { kind: "chargeback", amount: 1200, status: "succeeded" },
    ]);
    expect(await code(env.admin.orders.refund(order.id, { amount: 1 }, "after-dispute"))).toBe("VALIDATION_ERROR");
  });
  it("keeps the whole history of a payment", async () => {
    const o = await open();
    stripe.pay(o.pay.providerRef);
    await stripe.send(env.url, succeeded(o, "evt_history"));
    const order = (await o.c.checkout.get(o.checkout.id)).order!;
    await env.admin.orders.refund(order.id, { amount: 100, reason: "Scratch" }, "history");
    const p = await env.admin.payments.get(o.pay.id);
    expect(p.events).toMatchObject([{ id: "evt_history", status: "processed", duplicates: 0 }]);
    expect(p.refunds).toMatchObject([{ amount: 100, reason: "Scratch", status: "succeeded" }]);
    expect(p.history.map((h) => h.action)).toEqual(["refund.requested", "refund.succeeded"]);
    const kinds = (await env.admin.orders.timeline(order.id)).map((t) => t.kind);
    expect(kinds).toEqual(["order.placed", "refund.requested", "refund.succeeded"]);
  });
  it("tells the owners about a refund that failed when the store has not set an address for alerts", async () => {
    for (const [email, role] of [
      ["owner-one@example.com", "owner"],
      ["owner-two@example.com", "owner"],
      ["helper@example.com", "support"],
    ] as const)
      await createAdminUser(pool, env.keys.storeId, email, "a-long-test-password", role);
    const { order } = await paid();
    stripe.state.refund = { status: "failed" };
    const { refunds } = await env.admin.orders.refund(order.id, { amount: 100 }, "nobody-set-an-address");
    const told = await rows("SELECT recipient FROM emails WHERE template='refund_failed' AND dedupe_key LIKE $1 ORDER BY 1", [
      `refund_failed:${refunds[0]!.id}%`,
    ]);
    expect(told.map((r) => r.recipient)).toEqual(["owner-one@example.com", "owner-two@example.com"]);
    await pool.query("DELETE FROM admin_users WHERE store_id=$1", [env.keys.storeId]);
  });
  it("needs an idempotency key that is not one of ours", async () => {
    const { order } = await paid();
    const refund = (key: Record<string, string>) =>
      env.raw("POST", `/v1/admin/orders/${order.id}/refunds`, { "x-api-key": env.keys.secretKey, ...key }, { amount: 100 });
    expect((await refund({})).status).toBe(400);
    for (const key of ["cancel_x", "surplus_x", "external_x", "return_x", "chargeback_x"])
      expect((await refund({ "idempotency-key": key })).status).toBe(400);
  });
});

describe("money that comes after the checkout has ended", () => {
  const discount = async (limit: object) => {
    const couponCode = `LATE${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    await env.admin.discounts.create({ code: couponCode, type: "fixed", value: 300, ...limit });
    const product = await env.product(5, 1000);
    const start = async (email: string) => {
      const c = env.shop();
      await c.cart.add(product.id);
      const checkout = await c.checkout.create({ email, couponCode, shippingAddress: address, shippingMethodId: env.shippingMethodId });
      const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
      const settle = async () => {
        stripe.pay(pay.providerRef);
        await stripe.send(env.url, succeeded({ pay }));
        return (await c.checkout.get(checkout.id)).status;
      };
      return { c, checkout, pay, settle };
    };
    const uses = () =>
      count(
        "checkout_discounts d JOIN coupons u ON u.id=d.coupon_id JOIN checkouts k ON k.id=d.checkout_id WHERE u.code=$1 AND k.status='completed'",
        [couponCode],
      );
    return { start, uses, product };
  };
  it("still gets the agreed price when nobody has used the discount code since", async () => {
    const { start, uses } = await discount({ usageLimit: 1, perCustomerLimit: 1 });
    const slow = await start("p@example.com");
    await slow.c.checkout.cancel(slow.checkout.id);
    expect(await slow.settle()).toBe("completed");
    expect(await uses()).toBe(1);
  });
  it.each([
    ["for everybody", { usageLimit: 1 }, "other@example.com"],
    ["for one customer", { perCustomerLimit: 1 }, "p@example.com"],
  ])("goes back when the limit of the discount code %s was reached in the meantime", async (_what, limit, next) => {
    const { start, uses, product } = await discount(limit);
    const slow = await start("p@example.com");
    await slow.c.checkout.cancel(slow.checkout.id);
    expect(await (await start(next)).settle()).toBe("completed");
    expect(await slow.settle()).toBe("cancelled");
    expect(await uses()).toBe(1);
    expect(await rows("SELECT amount, status FROM refunds WHERE payment_id=$1", [slow.pay.id])).toEqual([
      { amount: slow.checkout.total, status: "succeeded" },
    ]);
    expect(await env.stock(product.id)).toEqual({ on_hand: 4, reserved: 0 });
  });
  it("goes back when the customer has deleted the account since, because nobody knows the address any more", async () => {
    const c = env.shop();
    await c.auth.register({ email: "gone@example.com", password: "a-long-password", name: "Gone" });
    const product = await env.product(5, 1000);
    await c.cart.add(product.id);
    const checkout = await c.checkout.create({
      email: "gone@example.com",
      shippingAddress: address,
      shippingMethodId: env.shippingMethodId,
    });
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    await c.checkout.cancel(checkout.id);
    await c.customers.deleteAccount("a-long-password");
    stripe.pay(pay.providerRef);
    await stripe.send(env.url, succeeded({ pay }));
    expect(await count("orders WHERE checkout_id=$1", [checkout.id])).toBe(0);
    expect(await rows("SELECT amount, status FROM refunds WHERE payment_id=$1", [pay.id])).toEqual([{ amount: 1200, status: "succeeded" }]);
  });
  it("uses a discount code once when two late payments arrive at the same moment", async () => {
    const { start, uses } = await discount({ usageLimit: 1 });
    const both = [await start("a@example.com")];
    await both[0]!.c.checkout.cancel(both[0]!.checkout.id);
    both.push(await start("b@example.com"));
    await both[1]!.c.checkout.cancel(both[1]!.checkout.id);
    stripe.state.delayMs = 15;
    expect((await Promise.all(both.map((o) => o.settle()))).sort()).toEqual(["cancelled", "completed"]);
    expect(await uses()).toBe(1);
  });
});

describe("the Stripe adapter", () => {
  const input = (currency: string) => ({
    amount: 700,
    currency,
    idempotencyKey: `pay_${currency}`,
    metadata: { paymentId: `pay_${currency}` },
    details: {},
    customer: { email: "a@example.com" },
    expiresAt: new Date(Date.now() + 60_000),
    repeated: false,
  });
  it.each([
    ["usd", 1],
    ["jpy", 1],
    ["isk", 1],
    ["kwd", 10],
  ])("writes amounts in %s the way Stripe wants them, in every direction", async (currency, factor) => {
    const provider = adapter();
    const { ref, amount } = await provider.createIntent(input(currency));
    expect([amount, stripe.intents.get(ref).amount]).toEqual([700, 700 * factor]);
    stripe.pay(ref);
    expect((await provider.retrieveIntent(ref)).amount).toBe(700);
    expect(toProviderEvent(stripe.event("payment_intent.succeeded", stripe.intents.get(ref)) as any)).toMatchObject({ amount: 700 });
    const refund = await provider.refund!({ ref, amount: 300, currency, idempotencyKey: `re_${currency}` });
    const theirs = stripe.refunds.get(refund.ref);
    expect(theirs.amount).toBe(300 * factor);
    expect(toProviderEvent(stripe.event("refund.updated", theirs) as any)?.refund).toMatchObject({ amount: 300 });
    const dispute = { id: "dp", payment_intent: ref, amount: 400 * factor, currency, status: "lost" };
    expect(toProviderEvent(stripe.event("charge.dispute.closed", dispute) as any)?.dispute).toMatchObject({ amount: 400 });
    const range = { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) };
    expect((await provider.listTransactions!(range)).find((t) => t.ref === ref)?.amount).toBe(700);
    expect((await provider.listRefunds!(range)).find((r) => r.ref === refund.ref)?.amount).toBe(300);
    // These belong to no order of this store, so they must not turn up in later comparisons.
    stripe.intents.delete(ref);
    stripe.refunds.delete(refund.ref);
  });
  // How many of Stripe's units make one dollar, yen and so on, from https://docs.stripe.com/currencies
  it.each([
    ["usd", 100],
    ["pkr", 100],
    ["huf", 100],
    ["jpy", 1],
    ["krw", 1],
    ["xof", 1],
    ["isk", 100],
    ["bhd", 1000],
    ["jod", 1000],
    ["kwd", 1000],
    ["omr", 1000],
    ["tnd", 1000],
  ])("charges in %s exactly what the customer has seen", async (currency, units) => {
    const { ref } = await adapter().createIntent({ ...input(currency), idempotencyKey: `seen_${currency}` });
    expect(stripe.intents.get(ref).amount / units).toBe(Number.parseFloat(formatAmount(700, currency)));
    expect(Number(formatMoney(700, currency, "en").replace(/[^\d.]/g, ""))).toBe(Number.parseFloat(formatAmount(700, currency)));
    stripe.intents.delete(ref);
  });
  it("refuses a part of a króna, which Stripe cannot charge", async () => {
    expect(await code(adapter().createIntent({ ...input("isk"), amount: 750 }))).toBe("VALIDATION_ERROR");
  });
  it("refuses a currency whose amounts could be read in two ways", async () => {
    const before = stripe.intents.size;
    expect(await code(adapter().createIntent(input("ugx")))).toBe("VALIDATION_ERROR");
    expect(stripe.intents.size).toBe(before);
  });
});

describe("two checkouts of one cart", () => {
  /** The customer starts to pay, changes something in the order and starts again. The first payment cannot always be called off. */
  const twice = async () => {
    const product = await env.product(5, 1000);
    const c = env.shop();
    await c.cart.add(product.id);
    const input = { email: "p@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId };
    const start = async () => {
      const checkout = await c.checkout.create(input);
      const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
      const settle = async () => {
        stripe.pay(pay.providerRef);
        return (await stripe.send(env.url, succeeded({ pay }))).status;
      };
      return { checkout, pay, settle };
    };
    const first = await start();
    await c.checkout.cancel(first.checkout.id);
    const second = await start();
    const result = async () => ({
      orders: await count("orders o JOIN checkouts k ON k.id=o.checkout_id WHERE k.id = ANY($1)", [
        [first.checkout.id, second.checkout.id],
      ]),
      refunds: await rows("SELECT payment_id, amount, status FROM refunds WHERE payment_id = ANY($1)", [[first.pay.id, second.pay.id]]),
      stock: await env.stock(product.id),
    });
    return { c, first, second, result };
  };
  it("make one order when the first payment arrives after the second", async () => {
    const { first, second, result } = await twice();
    await second.settle();
    await first.settle();
    expect(await result()).toEqual({
      orders: 1,
      refunds: [{ payment_id: first.pay.id, amount: 1200, status: "succeeded" }],
      stock: { on_hand: 4, reserved: 0 },
    });
  });
  it("make one order when the first payment arrives before the second", async () => {
    const { c, first, second, result } = await twice();
    await first.settle();
    expect(await code(c.payments.create({ checkoutId: second.checkout.id, provider: "stripe" }))).toBe("CONFLICT");
    await second.settle();
    await pool.query("UPDATE checkouts SET expires_at=now() WHERE id=$1 AND status='awaiting_payment'", [second.checkout.id]);
    await env.payments.expireDue();
    expect(await result()).toEqual({
      orders: 1,
      refunds: [{ payment_id: second.pay.id, amount: 1200, status: "succeeded" }],
      stock: { on_hand: 4, reserved: 0 },
    });
  });
  it("make one order when both payments arrive at the same moment", async () => {
    const { first, second, result } = await twice();
    stripe.state.delayMs = 15;
    expect(await Promise.all([first.settle(), second.settle()])).toEqual([200, 200]);
    const { orders, refunds } = await result();
    expect([orders, refunds.length, refunds[0].amount, refunds[0].status]).toEqual([1, 1, 1200, "succeeded"]);
  });
});

describe("bank transfer", () => {
  const bank = { bankName: "Habib Bank", accountTitle: "Test Store", iban: "PK36SCBL0000001123456702", holdHours: 24 };
  beforeAll(() => pool.query("UPDATE stores SET bank_transfer=$1", [bank]));
  async function order() {
    const product = await env.product(3);
    const c = env.shop();
    await c.cart.add(product.id);
    const checkout = await c.checkout.create({
      email: "bank@example.com",
      shippingAddress: address,
      shippingMethodId: env.shippingMethodId,
    });
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "bank_transfer" });
    return { product, c, checkout, pay };
  }
  it("shows the details, reserves longer, and confirms only the exact amount with a fresh reference", async () => {
    const o = await order();
    expect(o.pay.action).toMatchObject({
      type: "instructions",
      amount: 1200,
      reference: o.pay.providerRef,
      details: expect.arrayContaining([{ label: "Bank", value: "Habib Bank" }]),
    });
    // Asking again shows the same transfer, and the customer gets the details by email once.
    expect((await o.c.payments.create({ checkoutId: o.checkout.id, provider: "bank_transfer" })).action).toEqual(o.pay.action);
    const mails = (await pool.query("SELECT template, data FROM emails WHERE recipient='bank@example.com'")).rows;
    expect(mails).toHaveLength(1);
    const mail = renderEmail(mails[0].template, mails[0].data);
    for (const part of ["12.00", o.pay.providerRef, "Bank: Habib Bank", "PK36SCBL0000001123456702"]) expect(mail.text).toContain(part);
    const hours = (new Date((await o.c.checkout.get(o.checkout.id)).expiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect((await o.c.payments.verify(o.checkout.id)).order).toBeNull();
    expect(await env.admin.transfers.list({ direction: "in", status: "pending" })).toMatchObject([
      { ref: o.pay.providerRef, amount: 1200, email: "bank@example.com" },
    ]);

    expect(await code(env.admin.transfers.confirm(o.pay.providerRef, { amount: 1100, bankReference: "FT-1" }))).toBe("VALIDATION_ERROR");
    await Promise.all([1, 2, 3].map(() => env.admin.transfers.confirm(o.pay.providerRef, { amount: 1200, bankReference: "FT-1" })));
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(1);

    const second = await order();
    expect(await code(env.admin.transfers.confirm(second.pay.providerRef, { amount: 1200, bankReference: "FT-1" }))).toBe("CONFLICT");
    await env.admin.transfers.reject(second.pay.providerRef, { note: "Nothing arrived" });
    expect((await second.c.checkout.get(second.checkout.id)).payment).toMatchObject({ status: "failed", failure: "Nothing arrived" });
  });
  it("a refund stays pending until staff have sent the money", async () => {
    const o = await order();
    await env.admin.transfers.confirm(o.pay.providerRef, { amount: 1200, bankReference: "FT-2" });
    const placed = (await o.c.checkout.get(o.checkout.id)).order!;
    expect((await env.admin.orders.update(placed.id, { status: "cancelled" })).status).toBe("cancelling");
    expect((await env.stock(o.product.id)).on_hand).toBe(2);
    const [r] = await env.admin.refunds.list({ status: "pending" });
    expect(r).toMatchObject({ amount: 1200, needsPayout: true });
    expect(await code(env.admin.refunds.payout(r!.id, { status: "succeeded" }))).toBe("VALIDATION_ERROR");
    await env.admin.refunds.payout(r!.id, { status: "succeeded", bankReference: "OUT-9" });
    expect(await env.admin.orders.get(placed.id)).toMatchObject({ status: "cancelled", paymentStatus: "refunded" });
    expect((await env.stock(o.product.id)).on_hand).toBe(3);
    expect(await code(env.admin.refunds.payout(r!.id, { status: "succeeded", bankReference: "OUT-9" }))).toBe("CONFLICT");
  });
  it("books a transfer that arrives after the customer gave up, or sends it back when the goods are gone", async () => {
    const late = async (soldOut: boolean) => {
      const o = await order();
      await o.c.checkout.cancel(o.checkout.id);
      expect(await env.stock(o.product.id)).toEqual({ on_hand: 3, reserved: 0 });
      if (soldOut) await env.admin.inventory.adjust(o.product.variants[0]!.id, { delta: -3, reason: "sold" });
      // Staff find it by the reference on the bank statement, in small letters or with a part missing.
      const [found] = await env.admin.transfers.list({ direction: "in", search: o.pay.providerRef.slice(3, 11).toLowerCase() });
      expect(found).toMatchObject({ ref: o.pay.providerRef, status: "cancelled", email: "bank@example.com" });
      await env.admin.transfers.confirm(found!.ref, { amount: 1200, bankReference: `LATE-${soldOut}` });
      return o;
    };
    const fine = await late(false);
    expect((await fine.c.checkout.get(fine.checkout.id)).status).toBe("completed");
    expect(await env.stock(fine.product.id)).toEqual({ on_hand: 2, reserved: 0 });
    const gone = await late(true);
    expect((await gone.c.checkout.get(gone.checkout.id)).status).toBe("cancelled");
    const payout = (await env.admin.transfers.list({ direction: "out", status: "pending", search: "bank@example.com" }))[0]!;
    expect(payout).toMatchObject({ amount: 1200, orderId: null });
    await env.admin.refunds.payout(payout.ref, { status: "succeeded", bankReference: "BACK-1" });
    expect(await rows("SELECT status FROM refunds WHERE payment_id=$1", [gone.pay.id])).toEqual([{ status: "succeeded" }]);
  });
  it("calls off every other request for the cart as soon as one of them is paid", async () => {
    const o = await order();
    await o.c.checkout.cancel(o.checkout.id);
    const again = await o.c.checkout.create({
      email: "bank@example.com",
      shippingAddress: address,
      shippingMethodId: env.shippingMethodId,
    });
    const card = await o.c.payments.create({ checkoutId: again.id, provider: "stripe" });
    await env.admin.transfers.confirm(o.pay.providerRef, { amount: 1200, bankReference: "FT-first" });
    expect(await count("orders WHERE checkout_id=$1", [o.checkout.id])).toBe(1);
    expect((await o.c.checkout.get(again.id)).status).toBe("cancelled");
    expect(stripe.intents.get(card.providerRef).status).toBe("canceled");

    const p = await order();
    await p.c.checkout.cancel(p.checkout.id);
    const next = await p.c.checkout.create({ email: "bank@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    const transfer = await p.c.payments.create({ checkoutId: next.id, provider: "bank_transfer" });
    await env.admin.transfers.confirm(p.pay.providerRef, { amount: 1200, bankReference: "FT-second" });
    // Nobody has to check the other transfer on the bank statement any more.
    expect(await env.admin.transfers.list({ search: transfer.providerRef })).toMatchObject([{ status: "cancelled" }]);
  });
  it("is offered only when the store has set it up, and a server key cannot change the account", async () => {
    expect((await env.shop().store.get()).paymentProviders).toContain("bank_transfer");
    expect(
      (await env.raw("PATCH", "/v1/admin/settings", { "x-api-key": env.keys.secretKey }, { bankTransfer: { ...bank, iban: "PK00THIEF" } }))
        .status,
    ).toBe(403);
    await pool.query("UPDATE stores SET bank_transfer=NULL");
    expect((await env.shop().store.get()).paymentProviders).not.toContain("bank_transfer");
  });
});

describe("reconciliation", () => {
  const day = 86_400_000;
  const range = () => ({
    provider: "stripe",
    from: new Date(Date.now() - day).toISOString(),
    to: new Date(Date.now() + 60_000).toISOString(),
  });
  /** Old enough that a missing webhook is a fact and not just slow. */
  const age = async (id: string, ref: string) => {
    await pool.query("UPDATE payments SET created_at=now() - interval '2 hours', updated_at=now() - interval '2 hours' WHERE id=$1", [id]);
    stripe.intents.get(ref).created -= 7200;
  };
  it("finds every kind of difference, repairs the safe ones and leaves the rest to people", async () => {
    await pool.query("UPDATE stores SET alert_email='shop@example.com'");
    await env.admin.reconciliation.run(range());
    const clean = await env.admin.reconciliation.run(range());
    // Left over from earlier tests: the amount that was changed at the provider on purpose, and the refund we had not heard of (repaired by the first run).
    const known = new Set(clean.issues.map((i) => i.paymentId));

    const missed = await open();
    stripe.pay(missed.pay.providerRef);
    await age(missed.pay.id, missed.pay.providerRef);
    const lostRef = await open();
    stripe.pay(lostRef.pay.providerRef);
    await age(lostRef.pay.id, lostRef.pay.providerRef);
    await pool.query("UPDATE payments SET provider_ref=NULL WHERE id=$1", [lostRef.pay.id]);
    const reversed = await paid();
    stripe.pay(reversed.pay.providerRef, "canceled");
    const shrunk = await paid();
    stripe.intents.get(shrunk.pay.providerRef).amount = 999;
    const gone = await paid();
    stripe.intents.delete(gone.pay.providerRef);
    stripe.intents.set("pi_stranger", {
      id: "pi_stranger",
      status: "succeeded",
      amount: 77,
      currency: "usd",
      created: Math.floor(Date.now() / 1000) - 7200,
      metadata: {},
    });
    const outside = await paid();
    stripe.refundOutside(outside.pay.providerRef, 300);
    const bounced = await paid();
    const bouncedRefund = await env.admin.orders.refund(bounced.order.id, { amount: 100 }, "bounced");
    const ref = (await rows("SELECT provider_ref FROM refunds WHERE id=$1", [bouncedRefund.refunds[0]!.id]))[0].provider_ref;
    stripe.refunds.get(ref).status = "failed";
    const phantom = await paid();
    const phantomRefund = await env.admin.orders.refund(phantom.order.id, { amount: 100 }, "phantom");
    const phantomRef = (await rows("SELECT provider_ref FROM refunds WHERE id=$1", [phantomRefund.refunds[0]!.id]))[0].provider_ref;
    stripe.refunds.set(phantomRef, { ...stripe.refunds.get(phantomRef), created: 0, status: "canceled" });

    const run = await env.admin.reconciliation.run(range());
    const fresh = run.issues.filter((i) => !known.has(i.paymentId) || i.paymentId === null);
    const of = (paymentId: string) => fresh.filter((i) => i.paymentId === paymentId).map((i) => `${i.kind}:${i.status}`);
    expect(of(missed.pay.id)).toEqual(["missing_confirmation:recovered"]);
    expect(of(lostRef.pay.id)).toEqual(["missing_confirmation:recovered"]);
    expect(of(reversed.pay.id)).toEqual(["reversed:open"]);
    expect(of(shrunk.pay.id)).toEqual(["amount_mismatch:open"]);
    expect(of(gone.pay.id)).toEqual(["missing_at_provider:open"]);
    expect(of(outside.pay.id)).toEqual(["refund_not_recorded:recovered"]);
    expect(of(bounced.pay.id)).toEqual(["refund_state:recovered"]);
    expect(of(phantom.pay.id)).toEqual(["refund_missing_at_provider:open"]);
    expect(fresh.find((i) => i.providerRef === "pi_stranger")).toMatchObject({ kind: "unknown_payment", status: "open" });

    // What was repaired is really repaired, and nothing else was touched.
    expect((await missed.c.checkout.get(missed.checkout.id)).status).toBe("completed");
    expect((await lostRef.c.checkout.get(lostRef.checkout.id)).status).toBe("completed");
    expect((await env.admin.orders.get(outside.order.id)).refunded).toBe(300);
    expect((await env.admin.orders.get(bounced.order.id)).refunded).toBe(0);
    expect(await env.admin.orders.get(reversed.order.id)).toMatchObject({ status: "confirmed", paymentStatus: "paid", refunded: 0 });
    expect(await count("emails WHERE template='payment_review' AND data->>'text' LIKE 'The daily comparison%'")).toBeGreaterThan(0);

    const issue = fresh.find((i) => i.kind === "reversed")!;
    await env.admin.reconciliation.resolve(issue.id, { note: "Customer paid again by transfer" });
    expect(await code(env.admin.reconciliation.resolve(issue.id, { note: "again" }))).toBe("NOT_FOUND");
    expect((await env.admin.reconciliation.issues({ status: "resolved" })).map((i) => i.id)).toEqual([issue.id]);
    const csv = await env.admin.reports.csv("reconciliation");
    expect(csv).toContain("missing_confirmation,recovered");
    await pool.query("UPDATE stores SET alert_email=NULL");
  });
  it("reports money without an order and customers who paid twice", async () => {
    const o = await open(1);
    stripe.pay(o.pay.providerRef);
    await age(o.pay.id, o.pay.providerRef);
    // A confirmed payment whose order and refund both never happened.
    await pool.query("UPDATE payments SET status='succeeded', next_check_at=now() + interval '1 day' WHERE id=$1", [o.pay.id]);
    await pool.query("UPDATE checkouts SET status='cancelled' WHERE id=$1", [o.checkout.id]);
    await pool.query("UPDATE variants SET reserved=0 WHERE product_id=$1", [o.product.id]);
    const run = await env.admin.reconciliation.run(range());
    expect(run.issues.filter((i) => i.paymentId === o.pay.id)).toMatchObject([{ kind: "payment_without_order", status: "open" }]);
    // The worker then returns the money.
    await pool.query("UPDATE payments SET next_check_at=now() WHERE id=$1", [o.pay.id]);
    await env.payments.work();
    expect(await rows("SELECT status, amount FROM refunds WHERE payment_id=$1", [o.pay.id])).toEqual([
      { status: "succeeded", amount: 1200 },
    ]);
  });
  it("runs once a day on one of the servers", async () => {
    await pool.query("DELETE FROM reconciliation_runs");
    const started = await Promise.all([1, 2, 3].map(() => env.reconciliation.runDue()));
    expect(started.reduce((a, b) => a + b, 0)).toBe(await count("reconciliation_runs WHERE started_by='system'"));
    expect(await count("reconciliation_runs WHERE provider='stripe'")).toBe(1);
    expect(await env.reconciliation.runDue()).toBe(0);
  });
  it("works for providers that have no list, and rejects bad ranges", async () => {
    const run = await env.admin.reconciliation.run({ ...range(), provider: "bank_transfer" });
    expect(run).toMatchObject({ status: "completed", open: 0 });
    expect(await code(env.admin.reconciliation.run({ ...range(), to: "2020-01-01T00:00:00Z" }))).toBe("VALIDATION_ERROR");
    expect(await code(env.admin.reconciliation.run({ ...range(), provider: "nobody" }))).toBe("VALIDATION_ERROR");
  });
});
