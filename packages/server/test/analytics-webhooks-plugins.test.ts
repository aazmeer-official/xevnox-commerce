import dns from "node:dns";
import { verifyWebhook } from "@xevnox/commerce/webhooks";
import {
  backoffSeconds,
  buildApp,
  type CommercePlugin,
  definePlugin,
  deliverWebhooks,
  isPublicAddress,
  MAX_WEBHOOK_ATTEMPTS,
  PluginError,
} from "@xevnox/commerce-server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import localCourier from "../../../examples/plugins/local-courier.mjs";
import { address, code, type Env, pool, receiver, setup } from "./helpers.js";

let env: Env;
const seen: string[] = [];
let flaky = 0;
const spy = definePlugin({
  name: "spy",
  version: "1.0.0",
  permissions: ["events:read"],
  config: z.object({}),
  setup(ctx) {
    ctx.on("*", (e) => void seen.push(`${e.type}:${e.id}`));
  },
});
const unreliable = definePlugin({
  name: "unreliable",
  version: "1.0.0",
  permissions: ["events:read"],
  config: z.object({}),
  setup(ctx) {
    ctx.on("order.paid", () => {
      if (flaky-- > 0) throw new Error("boom");
    });
  },
});
beforeAll(async () => {
  env = await setup(
    { plugins: [spy({}), unreliable({}), localCourier({ city: "Lahore", price: 150, blockedPostalCodes: ["99999"] })] },
    { timezone: "Asia/Karachi" },
  );
});
afterAll(() => env.teardown());
afterEach(() => vi.restoreAllMocks());

describe("analytics", () => {
  /** Buys, then moves the order (and optionally its refund) to a fixed instant. */
  async function orderAt(at: string, total: number, refund?: { amount: number; at: string }) {
    const p = await env.product(10, total - 200);
    const order = await env.buy(env.shop(), p.id);
    await pool.query("UPDATE orders SET created_at=$2 WHERE id=$1", [order.id, at]);
    if (refund) {
      await env.admin.payments.refund(order.paymentId, { amount: refund.amount }, `a-${order.id}`);
      await pool.query("UPDATE refunds SET created_at=$2 WHERE payment_id=$1", [order.paymentId, refund.at]);
    }
    return order;
  }
  it("separates gross, refunded and net, by local day, with inclusive ends", async () => {
    // Karachi is UTC+5: 19:00Z is already the next calendar day there.
    await orderAt("2026-03-09T18:59:59Z", 1000); // 9 March, 23:59:59 local
    await orderAt("2026-03-09T19:00:00Z", 2000); // 10 March, 00:00 local
    await orderAt("2026-03-10T18:59:59Z", 3000, { amount: 500, at: "2026-03-11T10:00:00Z" });
    await orderAt("2026-03-11T19:00:00Z", 7000); // 12 March
    const r = await env.admin.analytics.get({ from: "2026-03-10", to: "2026-03-11" });
    expect(r.range).toEqual({ from: "2026-03-10", to: "2026-03-11", timezone: "Asia/Karachi" });
    expect(r.totals).toMatchObject({ orders: 2, gross: 5000, refunded: 500, net: 4500, averageOrderValue: 2500 });
    expect(r.series).toEqual([
      { date: "2026-03-10", orders: 2, gross: 5000, refunded: 0, uncollected: 0, net: 5000 },
      { date: "2026-03-11", orders: 0, gross: 0, refunded: 500, uncollected: 0, net: -500 },
    ]);
    const utc = await env.admin.analytics.get({ from: "2026-03-09", to: "2026-03-09", timezone: "UTC" });
    expect(utc.totals.gross).toBe(3000);
  });
  it("handles a day that is 23 hours long", async () => {
    await orderAt("2026-03-08T04:30:00Z", 1000); // 7 March 23:30 in New York (UTC-5)
    await orderAt("2026-03-09T03:30:00Z", 4000); // 8 March 23:30 in New York (UTC-4, after the change)
    const r = await env.admin.analytics.get({ from: "2026-03-08", to: "2026-03-08", timezone: "America/New_York" });
    expect(r.totals.gross).toBe(4000);
  });
  it("counts a payment once however often it is confirmed, and leaves out refunds of payments without an order", async () => {
    const before = (await env.admin.analytics.get()).totals;
    const p = await env.product(1);
    const c = env.shop();
    await c.cart.add(p.id);
    const checkout = await c.checkout.create({ email: "o@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
    await c.payments.mockComplete(checkout.id);
    await Promise.all([1, 2, 3, 4].map(() => c.payments.verify(checkout.id)));
    const after = (await env.admin.analytics.get()).totals;
    expect([after.orders - before.orders, after.gross - before.gross]).toEqual([1, checkout.total]);
    // The same payment, but as if no order had ever been made from it.
    await pool.query("UPDATE refunds SET created_at=now()");
    const refunded = (await env.admin.analytics.get()).totals.refunded;
    await pool.query(
      `INSERT INTO checkouts (id,store_id,cart_id,token_hash,email,shipping_address,billing_address,lines,currency,subtotal,discount,shipping,tax,total,status,expires_at)
        SELECT 'chk_orphan',store_id,cart_id,token_hash,email,shipping_address,billing_address,lines,currency,subtotal,discount,shipping,tax,total,'expired',expires_at FROM checkouts WHERE id=$1`,
      [checkout.id],
    );
    await pool.query(
      `INSERT INTO payments (id,store_id,checkout_id,provider,provider_ref,amount,currency,status) SELECT 'pay_orphan',store_id,'chk_orphan','mock','orphan',amount,currency,'succeeded' FROM payments WHERE checkout_id=$1`,
      [checkout.id],
    );
    await env.admin.payments.refund("pay_orphan", { amount: checkout.total }, "orphan");
    expect((await env.admin.analytics.get()).totals.refunded).toBe(refunded);
  });
  it("reports status, best sellers, coupons, refunds and low stock", async () => {
    await env.admin.discounts.create({ code: "STATS", type: "fixed", value: 100 });
    const p = await env.product(8, 1000);
    await env.buy(env.shop(), p.id, 5, { couponCode: "STATS" });
    const cancelled = await env.buy(env.shop(), p.id, 1);
    await env.admin.orders.update(cancelled.id, { status: "cancelled" });
    const r = await env.admin.analytics.get();
    // Revenue of a product is what customers paid for it: 5 x 1000 minus the coupon.
    expect(r.bestSellers[0]).toEqual({ productId: p.id, title: p.title, units: 5, revenue: 4900 });
    expect(r.coupons).toContainEqual({ label: "STATS", automatic: false, orders: 1, discount: 100 });
    expect(r.orderStatus.find((s) => s.status === "cancelled")).toMatchObject({ paymentStatus: "refunded", count: 1 });
    expect(r.lowStock.find((v) => v.sku === p.variants[0]!.sku)?.available).toBe(3);
    expect(r.totals.net).toBe(r.totals.gross - r.totals.refunded);
    expect(r.series.reduce((n, d) => n + d.gross, 0)).toBe(r.totals.gross);
  });
  it("rejects bad ranges", async () => {
    expect(await code(env.admin.analytics.get({ from: "2026-02-01", to: "2026-01-01" }))).toBe("VALIDATION_ERROR");
    expect(await code(env.admin.analytics.get({ from: "2020-01-01", to: "2026-01-01" }))).toBe("VALIDATION_ERROR");
    expect(await code(env.admin.analytics.get({ timezone: "Mars/Base" }))).toBe("VALIDATION_ERROR");
  });
});

describe("outgoing webhooks", () => {
  it("delivers signed order events after commit, once per subscribed endpoint", async () => {
    const r = await receiver();
    const hook = await env.admin.webhooks.create({
      url: r.url,
      events: ["order.created", "order.paid", "order.shipped", "order.delivered", "order.refunded", "order.cancelled"],
    });
    const p = await env.product(5);
    const order = await env.buy(env.shop(), p.id);
    expect(r.requests).toHaveLength(0); // Nothing is sent while the customer waits.
    await env.worker.runOnce();
    await env.admin.orders.ship(order.id);
    await env.admin.orders.updateShipment(order.id, { status: "delivered" });
    await env.admin.payments.refund(order.paymentId, { amount: 1 }, "wh-1");
    const second = await env.buy(env.shop(), p.id);
    await env.admin.orders.update(second.id, { status: "cancelled" });
    await env.worker.runOnce();
    await env.worker.runOnce();
    const events = await Promise.all(
      r.requests.map((q) => verifyWebhook<{ order: { id: string } }>(q.body, q.headers["xevnox-signature"] as string, hook.secret)),
    );
    const types = (id: string) =>
      events
        .filter((e) => e.data.order.id === id)
        .map((e) => e.type)
        .sort();
    expect(types(order.id)).toEqual(["order.created", "order.delivered", "order.paid", "order.refunded", "order.shipped"]);
    expect(types(second.id)).toEqual(["order.cancelled", "order.created", "order.paid", "order.refunded"]);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    await env.admin.webhooks.remove(hook.id);
    r.close();
  });
  it("sends product, inventory and coupon events", async () => {
    const r = await receiver();
    const hook = await env.admin.webhooks.create({
      url: r.url,
      events: ["product.created", "product.updated", "inventory.updated", "coupon.created"],
    });
    const p = await env.product(5);
    await env.admin.products.update(p.id, { title: "Changed" });
    await env.admin.inventory.adjust(p.variants[0]!.id, { delta: 2, reason: "count" });
    await env.admin.discounts.create({ code: "HOOK", type: "percent", value: 5 });
    await env.worker.runOnce();
    const bodies = r.requests.map((q) => JSON.parse(q.body));
    expect(bodies.map((b) => b.type).sort()).toEqual(["coupon.created", "inventory.updated", "product.created", "product.updated"]);
    expect(bodies.find((b) => b.type === "inventory.updated").data).toMatchObject({ onHand: 7, available: 7, delta: 2 });
    await env.admin.webhooks.remove(hook.id);
    r.close();
  });
  it("does not take a receiver for reached because its error has no text", async () => {
    const hook = await env.admin.webhooks.create({ url: "http://two-addresses.test:9/", events: ["coupon.created"] });
    // A name with an IPv6 and an IPv4 address: Node tries both and then reports an AggregateError whose message is empty.
    const lookup = vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: object, done: (e: null, a: object[]) => void) =>
      done(null, [
        { address: "::1", family: 6 },
        { address: "127.0.0.1", family: 4 },
      ])) as unknown as typeof dns.lookup);
    await env.admin.webhooks.test(hook.id);
    await deliverWebhooks(pool, { allowPrivate: true });
    lookup.mockRestore();
    const [d] = (
      await pool.query(
        "SELECT status, (SELECT error FROM webhook_attempts a WHERE a.delivery_id=d.id) AS error FROM webhook_deliveries d WHERE endpoint_id=$1",
        [hook.id],
      )
    ).rows;
    expect(d).toMatchObject({ status: "pending", error: expect.stringContaining("ECONNREFUSED") });
    await env.admin.webhooks.remove(hook.id);
  });
  it("retries with backoff, records every attempt, gives up, and can be replayed", async () => {
    const r = await receiver();
    r.state.status = 500;
    const hook = await env.admin.webhooks.create({ url: r.url, events: ["coupon.created"] });
    await env.admin.discounts.create({ code: "RETRY", type: "percent", value: 5 });
    await deliverWebhooks(pool, { allowPrivate: true });
    const [first] = await env.admin.webhooks.deliveries({ endpointId: hook.id });
    expect(first).toMatchObject({ status: "pending", attempts: 1, log: [{ attempt: 1, status: 500, error: "Receiver responded 500" }] });
    const wait = (Date.parse(first!.nextAttemptAt!) - Date.now()) / 1000;
    expect(wait).toBeGreaterThan(25);
    expect(wait).toBeLessThan(31);
    expect(await deliverWebhooks(pool, { allowPrivate: true })).toBe(0); // Not due yet.
    r.state.status = 302; // Redirects are failures, they are never followed.
    for (let i = 1; i < MAX_WEBHOOK_ATTEMPTS; i++) {
      await pool.query("UPDATE webhook_deliveries SET next_attempt_at=now() WHERE id=$1", [first!.id]);
      await deliverWebhooks(pool, { allowPrivate: true });
    }
    const [failed] = await env.admin.webhooks.deliveries({ status: "failed" });
    expect(failed).toMatchObject({ id: first!.id, attempts: MAX_WEBHOOK_ATTEMPTS });
    expect(failed!.log).toHaveLength(MAX_WEBHOOK_ATTEMPTS);
    r.state.status = 204;
    await env.admin.webhooks.replay(first!.id);
    await deliverWebhooks(pool, { allowPrivate: true });
    expect((await env.admin.webhooks.deliveries({ endpointId: hook.id }))[0]!.status).toBe("delivered");
    expect(new Set(r.requests.map((q) => q.headers["xevnox-event-id"])).size).toBe(1); // The id is stable, so receivers can drop repeats.
    await env.admin.webhooks.remove(hook.id);
    r.close();
    expect([1, 2, 3, 4].map(backoffSeconds)).toEqual([30, 60, 120, 240]);
  });
  it("times out slow receivers and never sends the same delivery from two workers", async () => {
    const r = await receiver();
    const hook = await env.admin.webhooks.create({ url: r.url, events: ["coupon.created"] });
    await env.admin.discounts.create({ code: "TWICE", type: "percent", value: 5 });
    await Promise.all([1, 2, 3, 4].map(() => deliverWebhooks(pool, { allowPrivate: true })));
    expect(r.requests).toHaveLength(1);
    r.state.delayMs = 500;
    await env.admin.discounts.create({ code: "SLOW", type: "percent", value: 5 });
    await deliverWebhooks(pool, { allowPrivate: true, timeoutMs: 50 });
    expect((await env.admin.webhooks.deliveries({ endpointId: hook.id, status: "pending" }))[0]!.log[0]!.error).toMatch(/Timed out/);
    await env.admin.webhooks.remove(hook.id);
    r.close();
  });
  it("cannot be pointed at internal addresses", async () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "169.254.169.254",
      "192.168.1.1",
      "172.20.0.1",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "64:ff9b::7f00:1",
      "not-an-ip",
    ])
      expect([ip, isPublicAddress(ip)]).toEqual([ip, false]);
    for (const ip of ["8.8.8.8", "2606:4700::1111"]) expect(isPublicAddress(ip)).toBe(true);
    const strict = await buildApp({ pool, rateLimitMax: 1000 });
    for (const url of [
      "http://example.com/x",
      "https://127.0.0.1/x",
      "https://[::1]/x",
      "https://localhost/x",
      "https://2130706433/x",
      "https://user:pw@example.com/x",
    ]) {
      const res = await strict.app.inject({
        method: "POST",
        url: "/v1/admin/webhooks",
        headers: { "x-api-key": env.keys.secretKey },
        payload: { url, events: ["order.paid"] },
      });
      expect([url, res.statusCode]).toEqual([url, 400]);
    }
    await strict.app.close();
    // A name that resolves to a private address is stopped when the socket is opened.
    const hook = await env.admin.webhooks.create({ url: "http://localhost:9/x", events: ["coupon.created"] });
    await env.admin.discounts.create({ code: "SSRF", type: "percent", value: 5 });
    await deliverWebhooks(pool);
    expect((await env.admin.webhooks.deliveries({ endpointId: hook.id }))[0]!.log[0]!.error).toMatch(/private address/);
    await env.admin.webhooks.remove(hook.id);
  });
  it("verifies signatures strictly", async () => {
    const { signPayload } = await import("@xevnox/commerce-server");
    const body = JSON.stringify({ id: "evt_1", type: "order.paid" });
    const t = Math.floor(Date.now() / 1000);
    const good = signPayload("whsec_a", body, t);
    await expect(verifyWebhook(body, good, "whsec_a")).resolves.toMatchObject({ id: "evt_1" });
    await expect(verifyWebhook(`${body} `, good, "whsec_a")).rejects.toThrow("Invalid");
    await expect(verifyWebhook(body, good, "whsec_b")).rejects.toThrow("Invalid");
    await expect(verifyWebhook(body, good.replace(/t=\d+/, `t=${t + 1}`), "whsec_a")).rejects.toThrow("Invalid");
    await expect(verifyWebhook(body, null, "whsec_a")).rejects.toThrow("Invalid");
    await expect(verifyWebhook(body, signPayload("whsec_a", body, t - 600), "whsec_a")).rejects.toThrow("window");
  });
});

describe("plugins", () => {
  const plain = (p: Partial<CommercePlugin>): CommercePlugin => ({
    name: "x",
    version: "1",
    permissions: ["payments", "shipping", "email"],
    optional: false,
    setup() {},
    ...p,
  });
  const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

  it("offers plugin shipping rates and prices them on the server", async () => {
    const c = env.shop();
    await c.cart.add((await env.product(5)).id);
    const option = (await c.cart.shippingOptions({ country: "PK", city: "Lahore" })).find((o) => o.id === "local-courier:same-day")!;
    expect(option.price).toBe(150);
    expect((await c.cart.shippingOptions({ country: "PK", city: "Quetta" })).some((o) => o.id.startsWith("local-courier"))).toBe(false);
    const input = { email: "p@example.com", shippingMethodId: option.id };
    expect(await code(c.checkout.create({ ...input, shippingAddress: { ...address, city: "Quetta" } }))).toBe("SHIPPING_UNAVAILABLE");
    expect(await code(c.checkout.create({ ...input, shippingAddress: { ...address, postalCode: "99999" } }))).toBe("CHECKOUT_REJECTED");
    expect(await c.checkout.create({ ...input, shippingAddress: address })).toMatchObject({
      shipping: 150,
      shippingLabel: "Same-day courier",
    });
  });
  it("retries only the plugin whose handler failed", async () => {
    quiet();
    await env.worker.runOnce();
    seen.length = 0;
    flaky = 1;
    const order = await env.buy(env.shop(), (await env.product(1)).id);
    await env.worker.runOnce();
    await pool.query("UPDATE events SET next_attempt_at=now() WHERE handled_at IS NULL");
    await env.worker.runOnce();
    const { rows } = await pool.query(
      "SELECT id, attempts, handled_at IS NOT NULL AS done FROM events WHERE type='order.paid' AND payload #>> '{order,id}' = $1",
      [order.id],
    );
    expect(rows[0]).toMatchObject({ attempts: 2, done: true });
    expect(seen.filter((s) => s === `order.paid:${rows[0].id}`)).toHaveLength(1);
  });
  it("stops the server for a broken plugin, with a message that never contains the bad value", async () => {
    const strict = definePlugin({
      name: "strict",
      version: "1",
      permissions: [],
      config: z.object({ apiKey: z.string().startsWith("live_") }),
      setup() {},
    });
    const error = await buildApp({ pool, plugins: [strict({ apiKey: "super-secret" })] }).catch((e) => e);
    expect(error).toBeInstanceOf(PluginError);
    expect(error.message).toMatch(/strict.*apiKey/);
    expect(error.message).not.toContain("super-secret");
    for (const bad of [
      plain({ name: "Bad Name" }),
      plain({ version: "" }),
      plain({ setup: undefined as any }),
      plain({
        setup() {
          throw new Error("nope");
        },
      }),
    ])
      await expect(buildApp({ pool, plugins: [bad] })).rejects.toBeInstanceOf(PluginError);
    await expect(buildApp({ pool, plugins: [plain({}), plain({})] })).rejects.toThrow("twice");
  });
  it("skips a failing optional plugin completely and closes the rest in reverse order", async () => {
    const log = quiet();
    const closed: string[] = [];
    const provider = { name: "half", quote: async () => [] };
    const app = await buildApp({
      pool,
      plugins: [
        plain({
          name: "a",
          close() {
            closed.push("a");
          },
        }),
        plain({
          name: "b",
          optional: true,
          setup(ctx) {
            ctx.addShippingProvider(provider);
            throw new Error("no network");
          },
        }),
        plain({
          name: "c",
          close() {
            closed.push("c");
            throw new Error("close failed");
          },
        }),
      ],
    });
    expect(app.plugins.loaded.map((p) => p.name)).toEqual(["a", "c"]);
    expect(app.plugins.shipping).toEqual([]);
    await app.app.close();
    expect(closed).toEqual(["c", "a"]);
    expect(log.mock.calls.flat().join()).toMatch(/no network/);
  });
  it("refuses reserved or duplicate providers and late registration", async () => {
    const pay = (name: string) => ({ name }) as any;
    await expect(buildApp({ pool, plugins: [plain({ setup: (c) => c.addPaymentProvider(pay("free")) })] })).rejects.toThrow(
      "already exists",
    );
    await expect(
      buildApp({
        pool,
        plugins: [
          plain({ name: "a", setup: (c) => c.addPaymentProvider(pay("p")) }),
          plain({ name: "b", setup: (c) => c.addPaymentProvider(pay("p")) }),
        ],
      }),
    ).rejects.toThrow("already exists");
    let ctx: any;
    const app = await buildApp({
      pool,
      plugins: [
        plain({
          setup(c) {
            ctx = c;
          },
        }),
      ],
    });
    expect(() => ctx.on("*", () => {})).toThrow("during setup");
    await app.app.close();
  });
  it("a crashing validator blocks checkout, a crashing shipping provider only loses its own rates, and prices cannot be edited", async () => {
    quiet();
    let mode = "tamper";
    const { app, plugins } = await buildApp({
      pool,
      enableMock: true,
      rateLimitMax: 1000,
      plugins: [
        plain({
          name: "rules",
          permissions: ["shipping", "checkout:validate"],
          setup(ctx) {
            ctx.addShippingProvider({
              name: "down",
              quote: async () => {
                throw new Error("offline");
              },
            });
            ctx.addCheckoutValidator((c) => {
              if (mode === "crash") throw new Error("bug");
              (c.lines[0] as any).unitPrice = 1;
              return undefined;
            });
          },
        }),
      ],
    });
    expect(plugins.loaded).toHaveLength(1);
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    const { createCommerce, memoryStorage } = await import("@xevnox/commerce");
    const c = createCommerce({ apiUrl: url, publicKey: env.keys.publicKey, storage: memoryStorage() });
    await c.cart.add((await env.product(5)).id);
    expect((await c.cart.shippingOptions({ country: "PK" })).map((o) => o.name)).toEqual(["Standard"]);
    const input = { email: "v@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId };
    expect(await code(c.checkout.create(input))).toBe("PLUGIN_ERROR"); // Writing to the frozen copy throws.
    mode = "crash";
    expect(await code(c.checkout.create(input))).toBe("PLUGIN_ERROR");
    expect(await code(c.checkout.create({ ...input, shippingMethodId: "down:x" }))).toBe("PLUGIN_ERROR");
    await app.close();
  });
});
