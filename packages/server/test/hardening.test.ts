import { createCommerce, memoryStorage } from "@xevnox/commerce";
import { createAdmin } from "@xevnox/commerce/admin";
import { buildApp, canTransition, createAdminUser, createStore, deliverDue, refundTransitions, tx } from "@xevnox/commerce-server";
import { intentStatus, refundStatus, stripeProvider } from "@xevnox/commerce-stripe";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { address, code, type Env, pool, setup } from "./helpers.js";

const webhookSecret = "whsec_test_only";
const stripe = new Stripe("sk_test_dummy");
const intents = new Map<string, any>();
let n = 0;
let nextRefund: { status: string } | Error = { status: "succeeded" };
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
      if (["succeeded", "processing"].includes(i.status)) throw new Error("cannot cancel");
      i.status = "canceled";
      return i;
    },
  },
  refunds: {
    create: async (p: any) => {
      if (nextRefund instanceof Error) throw nextRefund;
      return { id: `re_${++n}`, status: nextRefund.status, ...p };
    },
  },
} as unknown as Stripe;

let env: Env;
beforeAll(async () => {
  env = await setup({ providers: [stripeProvider({ secretKey: "x", webhookSecret, client: fake })] });
});
afterAll(() => env.teardown());

async function stripeOrder(price = 1000) {
  const product = await env.product(5, price);
  const c = env.shop();
  await c.cart.add(product.id);
  const checkout = await c.checkout.create({ email: "s@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
  const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
  intents.get(pay.providerRef).status = "succeeded";
  const { order } = await c.payments.verify(checkout.id);
  return { product, pay, order: await env.admin.orders.get(order!.id) };
}
function webhook(type: string, object: object) {
  const payload = JSON.stringify({ id: `evt_${++n}`, type, data: { object } });
  return fetch(`${env.url}/webhooks/stripe`, {
    method: "POST",
    body: payload,
    headers: {
      "content-type": "application/json",
      "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret }),
    },
  });
}
const refundRow = async (paymentId: string) =>
  (await pool.query("SELECT * FROM refunds WHERE payment_id=$1 ORDER BY created_at", [paymentId])).rows;

describe("refund state", () => {
  it("never moves backwards and ignores duplicates", async () => {
    nextRefund = { status: "pending" };
    const { order, pay } = await stripeOrder();
    await env.admin.payments.refund(order.paymentId, { amount: 500 }, "r-back");
    const [r] = await refundRow(order.paymentId);
    const object = { id: r.provider_ref, payment_intent: pay.providerRef, amount: 500, metadata: { refundId: r.id } };
    for (const status of ["succeeded", "succeeded", "pending", "succeeded"])
      expect((await webhook("refund.updated", { ...object, status })).status).toBe(200);
    expect((await refundRow(order.paymentId)).map((x) => x.status)).toEqual(["succeeded"]);
    expect(await env.admin.orders.get(order.id)).toMatchObject({ paymentStatus: "partially_refunded", refunded: 500 });
    const events = await pool.query("SELECT count(*)::int AS n FROM events WHERE type='order.refunded' AND payload #>> '{order,id}' = $1", [
      order.id,
    ]);
    expect(events.rows[0].n).toBe(1);
    // A bank can still bounce a refund that was reported as successful.
    await webhook("refund.failed", { ...object, status: "failed" });
    await webhook("refund.updated", { ...object, status: "succeeded" });
    expect((await refundRow(order.paymentId))[0].status).toBe("failed");
    expect((await env.admin.orders.get(order.id)).paymentStatus).toBe("paid");
    nextRefund = { status: "succeeded" };
  });
  it("finds a refund by our own id when the webhook beats the API response", async () => {
    const { order, pay } = await stripeOrder();
    nextRefund = new Error("connection lost");
    expect(await code(env.admin.payments.refund(order.paymentId, { amount: 300 }, "r-early"))).toBe("INTERNAL_ERROR");
    const [r] = await refundRow(order.paymentId);
    await webhook("refund.updated", {
      id: "re_early",
      payment_intent: pay.providerRef,
      amount: 300,
      status: "succeeded",
      metadata: { refundId: r.id },
    });
    nextRefund = { status: "succeeded" };
    expect(await refundRow(order.paymentId)).toMatchObject([{ status: "succeeded", provider_ref: "re_early" }]);
  });
  it("records refunds made in the Stripe dashboard once", async () => {
    const { order, pay } = await stripeOrder();
    const object = { id: "re_external", payment_intent: pay.providerRef, amount: 400, status: "succeeded", metadata: {} };
    await Promise.all([webhook("refund.created", object), webhook("refund.updated", object)]);
    expect(await refundRow(order.paymentId)).toHaveLength(1);
    expect((await env.admin.orders.get(order.id)).refunded).toBe(400);
  });
  it("allows only forward transitions", () => {
    expect(canTransition(refundTransitions, "succeeded", "pending")).toBe(false);
    expect(canTransition(refundTransitions, "failed", "succeeded")).toBe(false);
    expect(canTransition(refundTransitions, "pending", "succeeded")).toBe(true);
  });
});

describe("cancelling a paid order", () => {
  it("refunds what is left, then restocks", async () => {
    const { order, product } = await stripeOrder();
    await env.admin.payments.refund(order.paymentId, { amount: 200 }, "c-part");
    const done = await env.admin.orders.update(order.id, { status: "cancelled" });
    expect(done).toMatchObject({ status: "cancelled", paymentStatus: "refunded", refunded: order.total });
    expect((await env.stock(product.id)).on_hand).toBe(5);
    expect(await code(env.admin.orders.update(order.id, { status: "cancelled" }))).toBe("INVALID_STATE_TRANSITION");
    expect((await env.stock(product.id)).on_hand).toBe(5);
  });
  it("does not restock when the refund is declined", async () => {
    const { order, product } = await stripeOrder();
    nextRefund = { status: "failed" };
    expect(await code(env.admin.orders.update(order.id, { status: "cancelled" }))).toBe("REFUND_FAILED");
    nextRefund = { status: "succeeded" };
    expect((await env.stock(product.id)).on_hand).toBe(4);
    expect((await env.admin.orders.get(order.id)).status).toBe("confirmed");
    expect((await env.admin.orders.update(order.id, { status: "cancelled" })).status).toBe("cancelled");
  });
  it("blocks shipping while a cancellation is unfinished, and resumes with a single refund", async () => {
    const { order, product } = await stripeOrder();
    nextRefund = new Error("connection lost");
    expect(await code(env.admin.orders.update(order.id, { status: "cancelled" }))).toBe("INTERNAL_ERROR");
    nextRefund = { status: "succeeded" };
    expect(await code(env.admin.orders.ship(order.id))).toBe("INVALID_STATE_TRANSITION");
    expect(await code(env.admin.orders.update(order.id, { status: "processing" }))).toBe("INVALID_STATE_TRANSITION");
    const results = await Promise.all([1, 2, 3].map(() => code(env.admin.orders.update(order.id, { status: "cancelled" }))));
    expect(results).toContain("OK");
    expect(await refundRow(order.paymentId)).toHaveLength(1);
    expect((await env.stock(product.id)).on_hand).toBe(5);
  });
});

describe("payments", () => {
  it("maps every Stripe status", () => {
    expect(
      [
        "requires_payment_method",
        "requires_confirmation",
        "requires_action",
        "processing",
        "requires_capture",
        "canceled",
        "succeeded",
      ].map((s) => intentStatus(s as any)),
    ).toEqual(["pending", "pending", "pending", "pending", "pending", "cancelled", "succeeded"]);
    expect(["pending", "requires_action", "succeeded", "failed", "canceled"].map(refundStatus)).toEqual([
      "pending",
      "pending",
      "succeeded",
      "failed",
      "failed",
    ]);
  });
  it.each([
    ["amount", { amount: 1 }],
    ["currency", { currency: "jpy" }],
  ])("refuses an intent whose %s differs from the checkout", async (_name, tampered) => {
    const c = env.shop();
    await c.cart.add((await env.product(1)).id);
    const checkout = await c.checkout.create({ email: "s@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    Object.assign(intents.get(pay.providerRef), { status: "succeeded", ...tampered });
    expect(await code(c.payments.verify(checkout.id))).toBe("PAYMENT_FAILED");
    expect((await c.checkout.get(checkout.id)).order).toBeNull();
  });
  it("keeps the reservation while a payment is still processing", async () => {
    const product = await env.product(1);
    const c = env.shop();
    await c.cart.add(product.id);
    const checkout = await c.checkout.create({ email: "s@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    intents.get(pay.providerRef).status = "processing";
    expect(await code(c.checkout.cancel(checkout.id))).toBe("CONFLICT");
    expect((await env.stock(product.id)).reserved).toBe(1);
  });
  it("completes a free checkout without a provider, and only when it is really free", async () => {
    const product = await env.product(2);
    await env.admin.discounts.create({ code: "ALLFREE", type: "percent", value: 100 });
    const free = await env.admin.shipping.create({ name: "Pickup", country: "*", price: 0 });
    const c = env.shop();
    await c.cart.add(product.id);
    const paid = await c.checkout.create({ email: "f@example.com", shippingAddress: address, shippingMethodId: free.id });
    expect(await code(c.payments.create({ checkoutId: paid.id, provider: "free" }))).toBe("VALIDATION_ERROR");
    const checkout = await c.checkout.create({
      email: "f@example.com",
      shippingAddress: address,
      shippingMethodId: free.id,
      couponCode: "allfree",
    });
    expect(checkout.total).toBe(0);
    expect((await c.payments.create({ checkoutId: checkout.id, provider: "stripe" })).provider).toBe("free");
    expect((await c.payments.verify(checkout.id)).status).toBe("completed");
  });
  it.each([undefined, "production", "staging"])("refuses mock payments when NODE_ENV is %s", async (value) => {
    vi.stubEnv("NODE_ENV", value);
    await expect(buildApp({ pool, enableMock: true })).rejects.toThrow("NODE_ENV");
    await expect(buildApp({ pool, allowPrivateWebhooks: true })).rejects.toThrow("NODE_ENV");
    vi.unstubAllEnvs();
  });
});

describe("database transactions", () => {
  it("reports the original error even when ROLLBACK fails, and drops the connection", async () => {
    const released: unknown[] = [];
    const client = {
      query: async (sql: string) => {
        if (sql === "ROLLBACK") throw new Error("connection terminated");
      },
      release: (e: unknown) => void released.push(e),
    };
    await expect(
      tx({ connect: async () => client } as any, async () => {
        throw new Error("the real problem");
      }),
    ).rejects.toThrow("the real problem");
    expect(released[0]).toBeInstanceOf(Error);
  });
});

describe("staff permissions", () => {
  const login = async (email: string) =>
    (await env.raw("POST", "/v1/admin/login", {}, { email, password: "a-long-test-password" })).body.token as string;
  it("enforces roles on the server", async () => {
    const tokens: Record<string, string> = {};
    for (const role of ["owner", "manager", "support"] as const) {
      await createAdminUser(pool, env.keys.storeId, `${role}@example.com`, "a-long-test-password", role);
      tokens[role] = await login(`${role}@example.com`);
    }
    const statuses = async (method: string, path: string, body?: unknown) =>
      Promise.all(
        ["owner", "manager", "support"].map(async (r) => (await env.raw(method, path, { "x-admin-token": tokens[r]! }, body)).status),
      );
    expect(await statuses("GET", "/v1/admin/orders")).toEqual([200, 200, 200]);
    expect(await statuses("GET", "/v1/admin/analytics")).toEqual([200, 200, 403]);
    expect(await statuses("POST", "/v1/admin/payments/none/refunds", { amount: 1 })).toEqual([400, 400, 403]);
    expect(await statuses("PATCH", "/v1/admin/settings", { lowStockThreshold: 5 })).toEqual([200, 403, 403]);
    expect(await statuses("GET", "/v1/admin/staff")).toEqual([200, 403, 403]);
    expect(await statuses("GET", "/v1/admin/api-keys")).toEqual([200, 403, 403]);
    // A server key cannot create staff or keys.
    expect(
      (
        await env.raw(
          "POST",
          "/v1/admin/staff",
          { "x-api-key": env.keys.secretKey },
          { email: "x@example.com", password: "a-long-test-password", role: "owner" },
        )
      ).status,
    ).toBe(403);
    expect((await env.raw("POST", "/v1/admin/api-keys", { "x-api-key": env.keys.secretKey }, { kind: "secret", name: "x" })).status).toBe(
      403,
    );

    const staff = (await env.raw("GET", "/v1/admin/staff", { "x-admin-token": tokens.owner! })).body;
    const idOf = (role: string) => staff.find((s: any) => s.role === role).id;
    expect((await env.raw("DELETE", `/v1/admin/staff/${idOf("owner")}`, { "x-admin-token": tokens.owner! })).status).toBe(409);
    expect(
      (await env.raw("PATCH", `/v1/admin/staff/${idOf("manager")}`, { "x-admin-token": tokens.owner! }, { role: "support" })).status,
    ).toBe(200);
    expect((await env.raw("GET", "/v1/admin/orders", { "x-admin-token": tokens.manager! })).status).toBe(401);

    const log = (await env.raw("GET", "/v1/admin/audit", { "x-admin-token": tokens.owner! })).body;
    expect(log[0]).toMatchObject({ actor: "owner@example.com", action: "staff.role_changed", data: { from: "manager", to: "support" } });
  });
  it("protects every admin route", async () => {
    const routes = env.app.printRoutes({ commonPrefix: false });
    expect(routes).toContain("/v1/admin/products");
    const paths: [string, string][] = [
      ["GET", "products"],
      ["POST", "products"],
      ["PATCH", "products/x"],
      ["POST", "products/x/variants"],
      ["PATCH", "variants/x"],
      ["POST", "media"],
      ["POST", "inventory/x"],
      ["GET", "inventory/x"],
      ["GET", "coupons"],
      ["POST", "coupons"],
      ["PATCH", "coupons/x"],
      ["GET", "orders"],
      ["GET", "orders/x"],
      ["PATCH", "orders/x"],
      ["POST", "orders/x/shipment"],
      ["PATCH", "orders/x/shipment"],
      ["POST", "payments/x/refunds"],
      ["GET", "customers"],
      ["GET", "carts/abandoned"],
      ["GET", "analytics"],
      ["GET", "settings"],
      ["PATCH", "settings"],
      ["POST", "shipping-methods"],
      ["PATCH", "shipping-methods/x"],
      ["PUT", "tax-rates"],
      ["GET", "webhooks"],
      ["POST", "webhooks"],
      ["PATCH", "webhooks/x"],
      ["DELETE", "webhooks/x"],
      ["GET", "webhook-deliveries"],
      ["POST", "webhook-deliveries/x/replay"],
      ["GET", "staff"],
      ["POST", "staff"],
      ["PATCH", "staff/x"],
      ["DELETE", "staff/x"],
      ["GET", "api-keys"],
      ["POST", "api-keys"],
      ["POST", "api-keys/x/revoke"],
      ["GET", "audit"],
      ["GET", "me"],
      ["POST", "me/password"],
    ];
    for (const [method, path] of paths) {
      const body = method === "GET" || method === "DELETE" ? undefined : path === "orders/x" ? { status: "cancelled" } : {};
      expect([method, path, (await env.raw(method, `/v1/admin/${path}`, {}, body)).status]).toEqual([method, path, 401]);
      if (!path.startsWith("me"))
        expect([method, path, (await env.raw(method, `/v1/admin/${path}`, { "x-api-key": env.keys.publicKey }, body)).status]).toEqual([
          method,
          path,
          403,
        ]);
    }
  });
  it("rotates API keys without downtime", async () => {
    const token = await login("owner@example.com");
    const created = (await env.raw("POST", "/v1/admin/api-keys", { "x-admin-token": token }, { kind: "public", name: "website 2" })).body;
    expect(await code(env.shop(created.key).products.list())).toBe("OK");
    const listed = (await env.raw("GET", "/v1/admin/api-keys", { "x-admin-token": token })).body;
    expect(JSON.stringify(listed)).not.toContain(created.key);
    await env.raw("POST", `/v1/admin/api-keys/${created.id}/revoke`, { "x-admin-token": token });
    expect(await code(env.shop(created.key).products.list())).toBe("UNAUTHORIZED");
    expect(await code(env.shop().products.list())).toBe("OK");
  });
});

describe("background email", () => {
  it("holds no transaction open while a slow provider sends", async () => {
    await env.shop().auth.register({ email: "slow@example.com", password: "long-password-1", name: "Slow" });
    let open = -1;
    await deliverDue(pool, {
      send: async () => {
        const { rows } = await pool.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND state LIKE 'idle in transaction%'",
        );
        open = Math.max(open, rows[0].n);
      },
    });
    expect(open).toBe(0);
  });
});

describe("abuse limits", () => {
  it("shares login attempts between server instances", async () => {
    const other = await buildApp({ pool });
    const url = await other.app.listen({ port: 0, host: "127.0.0.1" });
    const attempt = (base: string) =>
      code(
        createCommerce({ apiUrl: base, publicKey: env.keys.publicKey, storage: memoryStorage() }).auth.login({
          email: "victim@example.com",
          password: "wrong-password",
        }),
      );
    const results: string[] = [];
    for (let i = 0; i < 12; i++) results.push(await attempt(i % 2 ? url : env.url));
    expect(results.slice(0, 10).every((r) => r === "UNAUTHORIZED")).toBe(true);
    expect(results.slice(10)).toEqual(["RATE_LIMITED", "RATE_LIMITED"]);
    await other.app.close();
  });
  it("limits coupon guessing but not valid coupons", async () => {
    await env.admin.discounts.create({ code: "REAL", type: "percent", value: 5 });
    const c = env.shop();
    await c.cart.add((await env.product(5)).id);
    let last = "";
    for (let i = 0; i < 31; i++) last = await code(c.cart.quote({ couponCode: `GUESS${i}` }));
    expect(last).toBe("RATE_LIMITED");
    await pool.query("DELETE FROM rate_limits");
    for (let i = 0; i < 35; i++) expect(await code(c.cart.quote({ couponCode: "real" }))).toBe("OK");
  });
});

describe("store isolation for new features", () => {
  it("keeps webhooks, analytics, shipments, discounts and media-less uploads apart", async () => {
    const other = await createStore(pool, "Other");
    const b = createAdmin({ apiUrl: env.url, secretKey: other.secretKey });
    const { order } = await stripeOrder();
    const hook = await env.admin.webhooks.create({ url: "http://127.0.0.1:9/x", events: ["order.paid"] });
    const coupon = await env.admin.discounts.create({ code: "MINE", type: "percent", value: 5 });
    expect((await b.webhooks.list()).endpoints).toEqual([]);
    expect(await code(b.webhooks.remove(hook.id))).toBe("NOT_FOUND");
    expect(await code(b.discounts.update(coupon.id, { active: false }))).toBe("NOT_FOUND");
    expect(await code(b.orders.ship(order.id))).toBe("ORDER_NOT_FOUND");
    expect(await code(b.orders.update(order.id, { status: "cancelled" }))).toBe("ORDER_NOT_FOUND");
    expect((await b.analytics.get()).totals).toMatchObject({ orders: 0, gross: 0 });
    // Each store counts its own orders, so numbers say nothing about the neighbours.
    expect(order.number).toBeGreaterThan(1001);
    const other1 = await b.products.create({
      title: "o",
      slug: "o",
      status: "active",
      variants: [{ sku: "o", title: "Default", price: 1000, stock: 1 }],
    });
    const pickup = await b.shipping.create({ name: "Pickup", country: "*", price: 0 });
    const c = env.shop(other.publicKey);
    await c.cart.add(other1.id);
    const first = await c.checkout.create({ email: "b@example.com", shippingAddress: address, shippingMethodId: pickup.id });
    await c.payments.create({ checkoutId: first.id, provider: "mock" });
    await c.payments.mockComplete(first.id);
    expect((await c.payments.verify(first.id)).order!.number).toBe(1001);
    expect(await b.customers.list()).toEqual([]);
    await env.admin.webhooks.remove(hook.id);
  });
});
