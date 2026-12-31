import { type Commerce, type CommerceError, createCommerce } from "@xevnox/commerce";
import { createAdmin } from "@xevnox/commerce/admin";
import { buildApp, createPool, createStore, migrate } from "@xevnox/commerce-server";
import { stripeProvider } from "@xevnox/commerce-stripe";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const pool = createPool(process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test");
const webhookSecret = "whsec_test_only";
const stripe = new Stripe("sk_test_dummy");
// A fake Stripe API client with real signature verification.
const intents = new Map<string, any>();
const refunds = new Map<string, any>();
let n = 0;
const fake = {
  webhooks: stripe.webhooks,
  paymentIntents: {
    create: async (p: any) => {
      const i = { id: `pi_${++n}`, client_secret: `cs_${n}`, status: "requires_payment_method", ...p };
      intents.set(i.id, i);
      return i;
    },
    retrieve: async (id: string) => intents.get(id),
    cancel: async (id: string) => {
      const i = intents.get(id);
      if (i.status === "succeeded") throw new Error("done");
      i.status = "canceled";
      return i;
    },
  },
  refunds: {
    create: async (p: any, o: any) => {
      const r = refunds.get(o.idempotencyKey) ?? { id: `re_${++n}`, status: "succeeded", ...p };
      refunds.set(o.idempotencyKey, r);
      return r;
    },
  },
} as unknown as Stripe;

let server: Awaited<ReturnType<typeof buildApp>>;
let url: string;
let keys: Awaited<ReturnType<typeof createStore>>;
let admin: ReturnType<typeof createAdmin>;
let shippingMethodId: string;
const address = { name: "Test", line1: "1 Street", city: "Lahore", postalCode: "54000", country: "PK" };
const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};
const shop = (publicKey = keys.publicKey): Commerce => createCommerce({ apiUrl: url, publicKey, storage: memory() });
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: CommerceError) => e.code,
  );
let sku = 0;
async function product(stock: number, price = 1000) {
  const s = `p${++sku}`;
  return admin.products.create({ title: s, slug: s, status: "active", variants: [{ sku: s, title: "Default", price, stock }] });
}
async function checkout(c: Commerce, productId: string, extra: { couponCode?: string; quantity?: number } = {}) {
  await c.cart.add(productId, extra.quantity ?? 1);
  return c.checkout.create({ email: "buyer@example.com", shippingAddress: address, shippingMethodId, couponCode: extra.couponCode });
}
const stock = async (id: string) => (await pool.query("SELECT on_hand, reserved FROM variants WHERE product_id=$1", [id])).rows[0];
const count = async (sql: string, p: unknown[]) => Number((await pool.query(sql, p)).rows[0].count);

beforeAll(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await migrate(pool);
  server = await buildApp({
    pool,
    enableMock: true,
    rateLimitMax: 10_000,
    providers: [stripeProvider({ secretKey: "x", webhookSecret, client: fake })],
  });
  url = await server.app.listen({ port: 0, host: "127.0.0.1" });
  keys = await createStore(pool, "A");
  admin = createAdmin({ apiUrl: url, secretKey: keys.secretKey });
  shippingMethodId = (await admin.shipping.create({ name: "Std", country: "*", price: 200 })).id;
  await admin.taxes.set({ country: "PK", rateBps: 1000 });
});
afterAll(async () => {
  await server.app.close();
  await pool.end();
});

describe("customer journey through the SDK", () => {
  it("register, browse, cart, coupon, pay, order, fulfil, refund", async () => {
    const c = shop();
    await c.auth.register({ email: "a@example.com", password: "long-password-1", name: "A" });
    const p = await product(5, 1000);
    await admin.discounts.create({ code: "TEN", type: "percent", value: 10 });
    expect((await c.products.list({ search: p.title })).items[0]!.id).toBe(p.id);

    let cart = await c.cart.add(p.id, 1);
    cart = await c.cart.update(cart.items[0]!.id, { quantity: 2 });
    expect(cart.subtotal).toBe(2000);
    const co = await c.checkout.create({ email: "a@example.com", shippingAddress: address, shippingMethodId, couponCode: "ten" });
    expect(co).toMatchObject({ subtotal: 2000, discount: 200, shipping: 200, tax: 180, total: 2180, status: "pending" });
    expect(await stock(p.id)).toMatchObject({ on_hand: 5, reserved: 2 });

    await c.payments.create({ checkoutId: co.id, provider: "mock" });
    // Verifying before the provider confirms must not create an order.
    expect((await c.payments.verify(co.id)).order).toBeNull();
    await c.payments.mockComplete(co.id);
    const done = await c.payments.verify(co.id);
    expect(done.status).toBe("completed");
    expect(await stock(p.id)).toMatchObject({ on_hand: 3, reserved: 0 });

    const [order] = await c.orders.getMyOrders();
    expect(order).toMatchObject({ id: done.order!.id, total: 2180, paymentStatus: "paid" });
    expect((await c.cart.get()).items).toHaveLength(0);

    await admin.orders.update(order!.id, { fulfillmentStatus: "shipped", trackingNumber: "T1" });
    expect(await code(admin.orders.update(order!.id, { status: "cancelled" }))).toBe("INVALID_STATE_TRANSITION");

    await admin.payments.refund(order!.paymentId, { amount: 180 }, "k1");
    await admin.payments.refund(order!.paymentId, { amount: 180 }, "k1");
    expect((await c.orders.get(order!.id)).paymentStatus).toBe("partially_refunded");
    expect(await code(admin.payments.refund(order!.paymentId, { amount: 2180 }, "k2"))).toBe("VALIDATION_ERROR");
    await admin.payments.refund(order!.paymentId, { amount: 2000 }, "k3");
    expect((await c.orders.get(order!.id)).paymentStatus).toBe("refunded");
  });
});

describe("security", () => {
  it("rejects bad keys and public keys on admin routes", async () => {
    expect(await code(shop("pk_nope").products.list())).toBe("UNAUTHORIZED");
    const res = await fetch(`${url}/v1/admin/orders`, { headers: { "x-api-key": keys.publicKey } });
    expect(res.status).toBe(403);
    expect(() => createCommerce({ apiUrl: url, publicKey: keys.secretKey })).toThrow("pk_");
  });
  it("ignores client-supplied prices", async () => {
    const p = await product(2);
    const cartRes = await (await fetch(`${url}/v1/carts`, { method: "POST", headers: { "x-api-key": keys.publicKey } })).json();
    const res = await fetch(`${url}/v1/carts/${cartRes.cart.id}/items`, {
      method: "POST",
      headers: { "x-api-key": keys.publicKey, "x-cart-token": cartRes.token, "content-type": "application/json" },
      body: JSON.stringify({ productId: p.id, quantity: 1, unitPrice: 1 }),
    });
    expect(res.status).toBe(400);
  });
  it("isolates stores", async () => {
    const other = await createStore(pool, "B");
    const p = await product(2);
    const b = shop(other.publicKey);
    expect(await code(b.products.get(p.id))).toBe("PRODUCT_NOT_FOUND");
    expect(await code(b.cart.add(p.id))).toBe("INVALID_PRODUCT_VARIANT");
    const bAdmin = createAdmin({ apiUrl: url, secretKey: other.secretKey });
    expect(await bAdmin.orders.list()).toEqual([]);
    const [order] = await admin.orders.list();
    expect(await code(bAdmin.orders.get(order!.id))).toBe("ORDER_NOT_FOUND");
    expect(await code(bAdmin.payments.refund(order!.paymentId, { amount: 1 }, "x"))).toBe("PAYMENT_FAILED");
    expect(await code(bAdmin.inventory.adjust(p.variants[0]!.id, { delta: 1, reason: "x" }))).toBe("INSUFFICIENT_STOCK");
  });
  it("hides other customers' orders", async () => {
    const c = shop();
    await c.auth.register({ email: "other@example.com", password: "long-password-2", name: "O" });
    const [order] = await admin.orders.list();
    expect(await code(c.orders.get(order!.id))).toBe("ORDER_NOT_FOUND");
    expect(await code(shop().orders.getMyOrders())).toBe("UNAUTHORIZED");
  });
  it("rate limits login", async () => {
    const limited = await buildApp({ pool, rateLimitMax: 3 });
    const statuses = [];
    for (let i = 0; i < 5; i++)
      statuses.push(
        (
          await limited.app.inject({
            method: "POST",
            url: "/v1/auth/login",
            headers: { "x-api-key": keys.publicKey },
            payload: { email: "a@example.com", password: "wrong-password" },
          })
        ).statusCode,
      );
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
    await limited.app.close();
  });
});

describe("concurrency", () => {
  it("does not oversell when many buyers check out at once", async () => {
    const p = await product(3);
    const buyers = Array.from({ length: 8 }, () => shop());
    await Promise.all(buyers.map((b) => b.cart.add(p.id)));
    const results = await Promise.all(
      buyers.map((b) => code(b.checkout.create({ email: "x@example.com", shippingAddress: address, shippingMethodId }))),
    );
    expect(results.filter((r) => r === "OK")).toHaveLength(3);
    expect(results.filter((r) => r === "INSUFFICIENT_STOCK")).toHaveLength(5);
    expect(await stock(p.id)).toMatchObject({ reserved: 3 });
  });
  it("enforces a coupon usage limit under contention", async () => {
    const p = await product(10);
    await admin.discounts.create({ code: "ONCE", type: "fixed", value: 100, usageLimit: 1 });
    const results = await Promise.all([0, 1, 2, 3].map(() => code(checkout(shop(), p.id, { couponCode: "ONCE" }))));
    expect(results.filter((r) => r === "OK")).toHaveLength(1);
  });
});

async function stripeCheckout(stockCount: number) {
  const p = await product(stockCount);
  const c = shop();
  const co = await checkout(c, p.id);
  const pay = await c.payments.create({ checkoutId: co.id, provider: "stripe" });
  return { p, c, co, pay };
}
function webhook(ref: string, secret = webhookSecret) {
  const payload = JSON.stringify({ id: `evt_${ref}`, type: "payment_intent.succeeded", data: { object: { id: ref } } });
  return fetch(`${url}/webhooks/stripe`, {
    method: "POST",
    body: payload,
    headers: { "content-type": "application/json", "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret }) },
  });
}

describe("payments and webhooks", () => {
  it("rejects a forged signature", async () => {
    const { pay, co, c } = await stripeCheckout(1);
    intents.get(pay.providerRef).status = "succeeded";
    expect((await webhook(pay.providerRef, "whsec_wrong")).status).toBe(401);
    expect((await c.checkout.get(co.id)).order).toBeNull();
  });
  it("a signed event alone cannot mark an unpaid intent as paid", async () => {
    const { pay, co, c } = await stripeCheckout(1);
    expect((await webhook(pay.providerRef)).status).toBe(200);
    expect((await c.checkout.get(co.id)).order).toBeNull();
  });
  it("duplicate concurrent webhooks create exactly one order", async () => {
    const { pay, co, p } = await stripeCheckout(2);
    intents.get(pay.providerRef).status = "succeeded";
    const res = await Promise.all([1, 2, 3, 4, 5].map(() => webhook(pay.providerRef)));
    expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await count("SELECT count(*) FROM orders WHERE checkout_id=$1", [co.id])).toBe(1);
    expect(await stock(p.id)).toMatchObject({ on_hand: 1, reserved: 0 });
  });
  it("retrying payment creation reuses one intent", async () => {
    const { c, co, pay } = await stripeCheckout(1);
    expect((await c.payments.create({ checkoutId: co.id, provider: "stripe" })).providerRef).toBe(pay.providerRef);
  });
  it("expiry releases stock and cancels the intent", async () => {
    const { p, co, pay } = await stripeCheckout(1);
    await pool.query("UPDATE checkouts SET expires_at=now() - interval '1 minute' WHERE id=$1", [co.id]);
    await server.payments.expireDue();
    expect(await stock(p.id)).toMatchObject({ on_hand: 1, reserved: 0 });
    expect(intents.get(pay.providerRef).status).toBe("canceled");
  });
  it("refunds a late payment when the stock has gone, even if delivered twice", async () => {
    const { p, co, pay } = await stripeCheckout(1);
    await pool.query("UPDATE checkouts SET expires_at=now() - interval '1 minute' WHERE id=$1", [co.id]);
    await server.payments.expireDue();
    await admin.inventory.adjust(p.variants[0]!.id, { delta: -1, reason: "sold elsewhere" });
    intents.get(pay.providerRef).status = "succeeded";
    expect((await webhook(pay.providerRef)).status).toBe(200);
    await admin.inventory.adjust(p.variants[0]!.id, { delta: 1, reason: "restock" });
    expect((await webhook(pay.providerRef)).status).toBe(200);
    expect(await count("SELECT count(*) FROM orders WHERE checkout_id=$1", [co.id])).toBe(0);
    expect(await count("SELECT count(*) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.checkout_id=$1", [co.id])).toBe(1);
  });
  it("a failed payment can be retried", async () => {
    const p = await product(1);
    const c = shop();
    const co = await checkout(c, p.id);
    await c.payments.create({ checkoutId: co.id, provider: "mock" });
    await c.payments.mockComplete(co.id, "failed");
    expect((await c.payments.verify(co.id)).order).toBeNull();
    await c.payments.create({ checkoutId: co.id, provider: "mock" });
    await c.payments.mockComplete(co.id);
    expect((await c.payments.verify(co.id)).status).toBe("completed");
  });
  it("cancelling an order restocks it", async () => {
    const p = await product(1);
    const c = shop();
    const co = await checkout(c, p.id);
    await c.payments.create({ checkoutId: co.id, provider: "mock" });
    await c.payments.mockComplete(co.id);
    const done = await c.payments.verify(co.id);
    await admin.orders.update(done.order!.id, { status: "cancelled" });
    expect(await stock(p.id)).toMatchObject({ on_hand: 1, reserved: 0 });
  });
});
