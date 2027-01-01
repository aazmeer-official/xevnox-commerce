import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp, createAdminUser, createStore, deliverDue, diskStorage, isPublicAddress, type Permission } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { address, adminRoutes, code, type Env, pool, setup, storefrontRoutes } from "./helpers.js";

let env: Env;
let owner: Record<string, string>;
const PASSWORD = "a-long-test-password";
beforeAll(async () => {
  env = await setup({
    publicUrl: "https://api.example.com",
    storage: diskStorage({ dir: await mkdtemp(join(tmpdir(), "xev-")), publicUrl: "https://api.example.com" }),
  });
  owner = await staff("owner");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(() => env.teardown());

const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
const key = () => ({ "x-api-key": env.keys.publicKey });
let people = 0;
/** Signs in somebody with a built-in role, or with a role that has exactly these permissions. */
async function staff(role: string | Permission[], storeId = env.keys.storeId): Promise<Record<string, string>> {
  const email = `person-${++people}@example.com`;
  let name = role as string;
  if (Array.isArray(role)) {
    name = `role-${people}`;
    await pool.query("INSERT INTO staff_roles (store_id,name,permissions) VALUES ($1,$2,$3)", [storeId, name, role]);
  }
  await createAdminUser(pool, storeId, email, PASSWORD, name);
  return { "x-admin-token": (await env.raw("POST", "/v1/admin/login", {}, { email, password: PASSWORD })).body.token };
}
async function customer() {
  const c = env.shop();
  const email = `c-${++people}@example.com`;
  const me = await c.auth.register({ email, password: PASSWORD, name: "Cara Customer" });
  const { token } = (await env.raw("POST", "/v1/auth/login", key(), { email, password: PASSWORD })).body;
  return { c, email, id: me.id, headers: { ...key(), "x-customer-token": token as string } };
}

describe("nobody gets further than their role", () => {
  it("managing keys does not lead to the rights of a server key", async () => {
    const clerk = await staff(["keys:write", "catalog:read"]);
    const create = (who: Record<string, string>, kind: string) => env.raw("POST", "/v1/admin/api-keys", who, { kind, name: "mine" });
    expect((await create(clerk, "public")).status).toBe(200);
    expect(await create(clerk, "secret")).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
    expect((await create(owner, "secret")).status).toBe(200);
    const limited = (permissions: string[], extra: object = {}) =>
      env.raw("POST", "/v1/admin/api-keys", clerk, { kind: "secret", name: "limited", permissions, ...extra });
    expect((await limited(["catalog:read"])).status).toBe(200); // No more than the clerk may do.
    expect((await limited(["catalog:read", "orders:read"])).status).toBe(403);
    expect((await limited(["keys:write"])).status).toBe(400);
    expect((await limited(["catalog:read"], { expiresAt: "2020-01-01T00:00:00Z" })).status).toBe(400);
    expect((await limited(["catalog:read"], { kind: "public" })).status).toBe(400);
  });
  it("a webhook sends out only what the person who sets it up may read", async () => {
    const clerk = await staff(["webhooks:write", "catalog:read"]);
    const create = (who: Record<string, string>, events: string[]) =>
      env.raw("POST", "/v1/admin/webhooks", who, { url: "http://127.0.0.1:9/hook", events });
    for (const event of [
      "order.created",
      "customer.created",
      "payment.succeeded",
      "gift_card.created",
      "return.requested",
      "checkout.created",
    ])
      expect([event, (await create(clerk, ["product.updated", event])).status]).toEqual([event, 403]);
    const mine = await create(clerk, ["product.updated", "inventory.updated"]);
    expect(mine.status).toBe(200);
    const patch = (body: object) => env.raw("PATCH", `/v1/admin/webhooks/${mine.body.id}`, clerk, body);
    expect((await patch({ events: ["order.paid"] })).status).toBe(403);
    expect((await patch({ active: false })).status).toBe(200);
    // Pointing somebody else's webhook for orders to another address would be the same trick.
    const orders = await create(owner, ["order.created"]);
    expect((await env.raw("PATCH", `/v1/admin/webhooks/${orders.body.id}`, clerk, { url: "http://127.0.0.1:9/mine" })).status).toBe(403);
    expect((await env.raw("POST", `/v1/admin/webhooks/${orders.body.id}/rotate-secret`, clerk)).status).toBe(403);
  });
  it("a report shows only what the person may also read directly", async () => {
    const analyst = await staff(["analytics:read"]);
    const get = async (who: Record<string, string>, name: string) => (await env.raw("GET", `/v1/admin/reports/${name}`, who)).status;
    for (const name of ["customers", "orders", "payments", "refunds", "gift-cards", "returns", "shipments", "reconciliation"])
      expect([name, await get(analyst, name), await get(owner, name)]).toEqual([name, 403, 200]);
    for (const name of ["sales", "product-sales", "products", "categories", "promotions", "taxes", "inventory"])
      expect([name, await get(analyst, name)]).toEqual([name, 200]);
    const offered = (await env.raw("GET", "/v1/admin/reports", analyst)).body.map((r: { name: string }) => r.name);
    expect(offered.sort()).toEqual(["categories", "inventory", "product-sales", "products", "promotions", "sales", "taxes"]);
  });
  it("a customer's page leaves out the orders for those who may not read orders", async () => {
    const buyer = await customer();
    const bought = await env.buy(buyer.c, (await env.product(2)).id);
    const page = async (who: Record<string, string>) =>
      (await env.raw("GET", `/v1/admin/customers/${bought.customerId}`, who)).body.recentOrders.map((o: { id: string }) => o.id);
    expect(await page(owner)).toEqual([bought.id]);
    expect(await page(await staff(["customers:read"]))).toEqual([]);
  });
  it("answers made-up report names with 404", async () => {
    for (const name of ["constructor", "__proto__", "toString", "nothing"])
      expect((await env.raw("GET", `/v1/admin/reports/${name}`, owner)).status).toBe(404);
  });
});

/** All rows of a store, as one number per table. */
async function fingerprint(storeId: string) {
  const tables = await rows(
    "SELECT table_name AS t FROM information_schema.columns WHERE column_name='store_id' AND table_schema='public' AND table_name NOT IN ('store_usage') ORDER BY 1",
  );
  const all: Record<string, string> = {};
  for (const { t } of tables)
    all[t] = (
      await rows(
        `SELECT count(*) || ' ' || COALESCE(md5(string_agg(x::text, '|' ORDER BY x::text)),'') AS f FROM ${t} x WHERE store_id=$1`,
        [storeId],
      )
    )[0].f;
  all.store = (await rows("SELECT md5(s::text) AS f FROM stores s WHERE id=$1", [storeId]))[0].f;
  return all;
}

describe("the dashboard's page", () => {
  it("tells the browser to keep other sites out", async () => {
    const { headers } = await fetch(`${env.url}/admin`);
    expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(headers.get("content-security-policy")).toContain("frame-ancestors");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("ids of somebody else", () => {
  it("lead nowhere on any admin route, and change nothing in the other store", async () => {
    const { admin } = env;
    // One of everything in our store.
    const p = await env.product(20, 1000);
    const file = await admin.products.create({
      title: "File",
      slug: "file",
      kind: "digital",
      status: "active",
      variants: [{ sku: "FILE", title: "Default", price: 500 }],
    });
    const added = await admin.products.addFile(file.variants[0]!.id, "a.pdf", new Blob(["pdf"]));
    const collection = await admin.collections.create({ title: "Ours", slug: "ours" });
    const category = await admin.categories.create({ name: "Ours" });
    const location = (await env.raw("POST", "/v1/admin/locations", owner, { name: "Second" })).body;
    const coupon = await admin.discounts.create({ code: "OURS", type: "percent", value: 5 });
    const zone = await admin.shipping.createZone({ name: "Ours", countries: ["DE"] });
    const me = await customer();
    const order = await env.buy(me.c, p.id, 2);
    await admin.orders.ship(order.id, {});
    await me.c.products.review(p.id, { rating: 5 });
    const [review] = await rows("SELECT id FROM reviews");
    await admin.orders.updateShipment(order.id, { status: "delivered" });
    const back = await me.c.orders.requestReturn(order.id, { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Broken" });
    const refund = await admin.payments.refund(order.paymentId, { amount: 100 }, "ours");
    await pool.query("UPDATE stores SET bank_transfer=$2 WHERE id=$1", [
      env.keys.storeId,
      { bankName: "HBL", accountTitle: "Ours", iban: "PK36SCBL0000001123456702", holdHours: 24 },
    ]);
    const buyer = env.shop();
    await buyer.cart.add(p.id);
    const open = await buyer.checkout.create({ email: "t@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
    await buyer.payments.create({ checkoutId: open.id, provider: "bank_transfer" });
    const [transfer] = await admin.transfers.list();
    const [card] = await admin.giftCards.create({ amount: 1000 });
    const hook = (await env.raw("POST", "/v1/admin/webhooks", owner, { url: "http://127.0.0.1:9/ours", events: ["order.paid"] })).body;
    const { deliveryId } = await admin.webhooks.test(hook.id);
    await pool.query("UPDATE webhook_deliveries SET status='failed' WHERE id=$1", [deliveryId]);
    const run = await admin.reconciliation.run({
      provider: "mock",
      from: new Date(Date.now() - 864e5).toISOString(),
      to: new Date().toISOString(),
    });
    await pool.query(
      "INSERT INTO reconciliation_issues (id,store_id,run_id,kind,message,status) VALUES ('rci_ours',$1,$2,'missing_at_provider','Test','open')",
      [env.keys.storeId, run.id],
    );
    await pool.query("INSERT INTO staff_roles (store_id,name,permissions) VALUES ($1,'ours','{catalog:read}')", [env.keys.storeId]);
    const [colleague] = await rows("SELECT id FROM admin_users WHERE store_id=$1 LIMIT 1", [env.keys.storeId]);
    const [apiKey] = await rows("SELECT id FROM api_keys WHERE store_id=$1 AND kind='public' LIMIT 1", [env.keys.storeId]);
    const variant = p.variants[0]!.id;
    const ids: Record<string, string> = {
      products: p.id,
      variants: variant,
      files: added.id,
      collections: collection.id,
      categories: category.id,
      inventory: variant,
      locations: location.id,
      coupons: coupon.id,
      reviews: review.id,
      orders: order.id,
      returns: back.id,
      payments: order.paymentId,
      refunds: refund.id,
      transfers: transfer!.ref,
      reconciliations: run.id,
      "reconciliation-issues": "rci_ours",
      "gift-cards": card!.id,
      customers: me.id,
      "shipping-zones": zone.id,
      "shipping-methods": env.shippingMethodId,
      webhooks: hook.id,
      "webhook-deliveries": deliveryId,
      staff: colleague.id,
      roles: "ours",
      "api-keys": apiKey.id,
    };
    // A request that would work with an id of the own store.
    const bodies: Record<string, unknown> = {
      "PATCH products": { title: "Stolen" },
      "POST products/variants": { sku: "STOLEN", title: "Stolen", price: 1 },
      "PATCH variants": { price: 1 },
      "POST variants/files": "FILE",
      "PATCH collections": { title: "Stolen" },
      "PATCH categories": { name: "Stolen" },
      "PUT collections/products": { productIds: [] },
      "POST inventory": { delta: 1, reason: "Stolen" },
      "PATCH locations": { name: "Stolen" },
      "PATCH coupons": { active: false },
      "PATCH reviews": { status: "approved" },
      "POST orders/notes": { body: "Stolen" },
      "PATCH orders": { status: "cancelled" },
      "POST orders/cash": { amount: 1 },
      "POST orders/shipment": {},
      "PATCH orders/shipment": { status: "returned" },
      "POST orders/returns": { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Stolen" },
      "POST orders/refunds": { amount: 1 },
      "POST returns/decision": { decision: "approved" },
      "POST returns/receive": {},
      "POST returns/refund": {},
      "POST payments/sync": {},
      "POST payments/refunds": { amount: 1 },
      "POST transfers/confirm": { amount: transfer!.amount, bankReference: "STOLEN" },
      "POST transfers/reject": { note: "Stolen" },
      "POST refunds/payout": { status: "failed", note: "Stolen" },
      "POST reconciliation-issues/resolve": { note: "Stolen" },
      "PATCH gift-cards": { status: "disabled" },
      "POST gift-cards/adjust": { delta: 1, note: "Stolen" },
      "POST gift-cards/replace-code": {},
      "PATCH customers": { name: "Stolen" },
      "PATCH shipping-zones": { name: "Stolen" },
      "PATCH shipping-methods": { price: 0 },
      "PATCH webhooks": { active: false },
      "POST webhooks/rotate-secret": {},
      "POST webhooks/test": {},
      "POST webhook-deliveries/replay": {},
      "PATCH staff": { role: "support" },
      "POST staff/mfa/reset": {},
      "POST api-keys/revoke": {},
    };
    const other = await createStore(pool, "Other store");
    const thief = { ...(await staff("owner", other.storeId)), "idempotency-key": "stolen" };
    const before = await fingerprint(env.keys.storeId);
    let tried = 0;
    for (const { method, path } of adminRoutes()) {
      // Plugins and reports have names that are the same for every store. Saving a role creates one of the own store.
      if (!path.includes(":") || /\/(plugins|reports)\//.test(path) || (method === "PUT" && path.includes("/roles/"))) continue;
      const [area, , ...rest] = path.slice("/v1/admin/".length).split("/");
      const name = `${method} ${[area, ...rest].join("/")}`;
      const needsBody = method !== "GET" && method !== "DELETE";
      expect([name, needsBody, !!ids[area!]]).toEqual([name, name in bodies, true]); // A new route needs a line above.
      const url = path.replace(/:\w+/, ids[area!]!);
      const res =
        bodies[name] === "FILE"
          ? await fetch(`${env.url}${url}?filename=x.pdf`, {
              method,
              body: "x",
              headers: { ...thief, "content-type": "application/octet-stream" },
            })
          : await env.raw(method, url, thief, needsBody ? bodies[name] : undefined);
      // Two kinds of "not found" have codes of their own: INVALID_PRODUCT_VARIANT (400) and PAYMENT_FAILED (402).
      const unknown = name === "POST payments/refunds" ? 402 : area === "variants" || area === "inventory" ? 400 : 404;
      expect([name, res.status]).toEqual([name, unknown]);
      tried++;
    }
    expect(tried).toBeGreaterThan(55);
    // Ids inside a body.
    const mine = (await env.raw("POST", "/v1/admin/collections", thief, { title: "Mine", slug: "mine" })).body;
    for (const [method, path, body] of [
      ["PUT", `/collections/${mine.id}/products`, { productIds: [p.id] }],
      ["POST", "/shipping-methods", { name: "X", zoneId: zone.id, price: 0 }],
      ["POST", "/inventory-transfers", { variantId: variant, from: location.id, to: location.id, quantity: 1 }],
      ["POST", "/categories", { name: "X", parentId: category.id }],
      ["POST", "/gift-cards", { amount: 1, customerId: me.id }],
    ] as const)
      expect([path, (await env.raw(method, `/v1/admin${path}`, thief, body)).status]).toEqual([
        path,
        expect.toSatisfy((s: number) => s === 400 || s === 404),
      ]);
    expect(await fingerprint(env.keys.storeId)).toEqual(before);
  });

  it("lead nowhere in the shop, for another customer or a guest", async () => {
    const p = await env.product(20, 1000);
    const me = await customer();
    await me.c.customers.addresses.create({ address });
    const [saved] = await me.c.customers.addresses.list();
    const [card] = await env.admin.giftCards.create({ amount: 1000 });
    const mine = await me.c.customers.giftCards.add(card!.code);
    const order = await env.buy(me.c, p.id, 2);
    await env.admin.orders.ship(order.id, {});
    const back = await me.c.orders.requestReturn(order.id, { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Broken" });
    const cart = await me.c.cart.add(p.id);
    const checkout = await me.c.checkout.create({ email: me.email, shippingAddress: address, shippingMethodId: env.shippingMethodId });
    const stranger = await customer();
    const headers = { ...stranger.headers, "x-cart-token": "wrong", "x-checkout-token": "wrong", "x-order-token": "wrong" };
    const ids: Record<string, string> = {
      "/v1/carts/:id": cart.id,
      "/v1/checkouts/:id": checkout.id,
      "/v1/customers/me/addresses/:id": saved!.id,
      "/v1/customers/me/gift-cards/:id": mine.id,
      "/v1/orders/mine/:id": order.id,
    };
    const bodies: Record<string, unknown> = {
      "PUT /v1/customers/me/addresses/:id": { address },
      "POST /v1/carts/:id/items": { productId: p.id, quantity: 1 },
      "PATCH /v1/carts/:id/items/:itemId": { quantity: 1 },
      "POST /v1/carts/:id/shipping": { country: "PK" },
      "POST /v1/carts/:id/quote": {},
      "PATCH /v1/checkouts/:id": { note: "Stolen" },
      "POST /v1/checkouts/:id/cancel": {},
      "POST /v1/checkouts/:id/payment": { provider: "mock" },
      "POST /v1/checkouts/:id/sync": {},
      "POST /v1/checkouts/:id/mock-pay": {},
      "POST /v1/orders/mine/:id/returns": { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Stolen" },
      "POST /v1/orders/mine/:id/returns/:returnId/cancel": {},
    };
    const before = await fingerprint(env.keys.storeId);
    let tried = 0;
    for (const { method, path } of storefrontRoutes()) {
      // These are public, or work with a secret link instead of an id.
      if (!path.includes(":") || /^\/v1\/(products|collections|downloads)\/|\/track\//.test(path)) continue;
      const name = `${method} ${path}`;
      const needsBody = method !== "GET" && method !== "DELETE";
      const prefix = Object.keys(ids).find((x) => path.startsWith(x));
      expect([name, needsBody, !!prefix]).toEqual([name, name in bodies, true]); // A new route needs a line above.
      const url = path.replace(":id", ids[prefix!]!).replace(":itemId", cart.items[0]!.id).replace(":returnId", back.id);
      expect([name, (await env.raw(method, url, headers, needsBody ? bodies[name] : undefined)).status]).toEqual([name, 404]);
      tried++;
    }
    expect(tried).toBeGreaterThan(20);
    for (const path of ["/v1/orders/track", "/v1/orders/track/invoice", "/v1/downloads/wrong"])
      expect([path, (await env.raw("GET", path, headers)).status]).toEqual([path, 404]);
    expect(await fingerprint(env.keys.storeId)).toEqual(before);
  });
});

describe("requests", () => {
  it("are checked before a large upload is read", async () => {
    for (const path of ["/v1/admin/media", "/v1/admin/variants/x/files?filename=a.pdf"]) {
      const status = await new Promise<number | string>((resolve, reject) => {
        const req = request(env.url + path, {
          method: "POST",
          headers: { "content-type": "application/octet-stream", "content-length": 4_000_000 },
        });
        const timer = setTimeout(() => resolve("still reading"), 1500);
        req.on("response", (res) => {
          clearTimeout(timer);
          resolve(res.statusCode!);
          req.destroy();
        });
        req.on("error", reject);
        req.write("x".repeat(1000)); // The rest never comes.
      });
      expect([path, status]).toEqual([path, 401]);
    }
  });
  it("cannot smuggle in a prototype, however it is written", async () => {
    for (const body of ['{"__proto__":{"a":1}}', '{"\\u005f_proto__":{"a":1}}', '{"a":{"constructor":{"prototype":{"b":1}}}}']) {
      const res = await fetch(`${env.url}/v1/carts/merge`, {
        method: "POST",
        body,
        headers: { ...key(), "content-type": "application/json" },
      });
      expect([body, res.status, (await res.json()).error.message]).toEqual([body, 400, "Invalid JSON"]);
    }
  });
  it("with characters that no database can store are refused and not an error of the server", async () => {
    const register = (name: string) =>
      env.raw("POST", "/v1/auth/register", key(), { email: `nul-${++people}@example.com`, password: PASSWORD, name });
    expect(await register("a\u0000b")).toMatchObject({ status: 400, body: { error: { code: "VALIDATION_ERROR" } } });
    expect((await register("عائشہ 👩‍🎨")).status).toBe(200);
    const c = env.shop();
    const p = await env.product(1);
    await c.cart.add(p.id);
    const details = { email: "nul@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId };
    expect(await code(c.checkout.create({ ...details, metadata: { note: "a\u0000b" } }))).toBe("VALIDATION_ERROR");
    expect(await code(c.products.list({ search: "\u0000" }))).toBe("VALIDATION_ERROR");
  });
  it("get an answer that no shared cache keeps when it belongs to one person", async () => {
    const me = await customer();
    const cache = async (path: string, headers: Record<string, string>) =>
      (await fetch(env.url + path, { headers })).headers.get("cache-control");
    expect(await cache("/v1/customers/me", me.headers)).toBe("private, no-store");
    expect(await cache("/v1/orders/mine", me.headers)).toBe("private, no-store");
    expect(await cache("/v1/admin/customers", owner)).toBe("private, no-store");
    expect(await cache("/v1/admin/customers", { "x-api-key": env.keys.secretKey })).toBe("private, no-store");
    expect(await cache("/v1/products", key())).toBeNull();
  });
  it("for images never reach other files of the storage", async () => {
    const asked: string[] = [];
    const storage = {
      name: "bucket",
      put: async () => ({ url: "" }),
      read: async (k: string) => {
        asked.push(k);
        return Buffer.from("secret");
      },
    };
    const { app } = await buildApp({ pool, storage });
    const get = async (k: string) => (await app.inject(`/media/${k}`)).statusCode;
    expect(await get("file_0123456789abcdef01234567")).toBe(404);
    expect(await get("..%2f.env")).toBe(404);
    expect(asked).toEqual([]);
    expect(await get("img_0123456789abcdef01234567.png")).toBe(200);
    await app.close();
  });
});

describe("guessing", () => {
  const login = (app: Awaited<ReturnType<typeof buildApp>>["app"], i: number) =>
    app.inject({ method: "POST", url: "/v1/auth/login", headers: key(), payload: { email: `nobody-${i}@example.com`, password: "x" } });
  it("stays slow when the general limit is raised for a busy shop", async () => {
    const { app } = await buildApp({ pool, rateLimitMax: 5000 });
    const statuses = [];
    for (let i = 0; i < 22; i++) statuses.push((await login(app, i)).statusCode);
    expect(statuses.filter((s) => s === 401)).toHaveLength(20);
    expect(statuses.slice(-2)).toEqual([429, 429]);
    await app.close();
    const wider = await buildApp({ pool, rateLimitMax: 5000, strictRateLimitMax: 25 });
    for (let i = 0; i < 25; i++) expect((await login(wider.app, 100 + i)).statusCode).toBe(401);
    expect((await login(wider.app, 200)).statusCode).toBe(429);
    await wider.app.close();
  });
  it("the password behind a stolen session is limited too", async () => {
    const me = await customer();
    const change = (currentPassword: string) =>
      env.raw("PATCH", "/v1/customers/me", me.headers, { currentPassword, newPassword: "another-long-password" });
    const leave = (password: string) => env.raw("POST", "/v1/customers/me/delete", me.headers, { password });
    for (let i = 0; i < 5; i++) expect([(await change(`wrong-${i}`)).status, (await leave(`wrong-${i}`)).status]).toEqual([403, 403]);
    expect([(await change(PASSWORD)).status, (await leave(PASSWORD)).status]).toEqual([429, 429]);
    // Changing the name needs no password and keeps working.
    expect((await env.raw("PATCH", "/v1/customers/me", me.headers, { name: "Cara" })).status).toBe(200);

    const colleague = await staff("support");
    const own = (currentPassword: string) =>
      env.raw("POST", "/v1/admin/me/password", colleague, { currentPassword, newPassword: "another-long-password" });
    for (let i = 0; i < 10; i++) expect((await own(`wrong-${i}`)).status).toBe(403);
    expect((await own(PASSWORD)).status).toBe(429);
  });
});

describe("passwords", () => {
  it("from older versions still work, and are stored in the stronger form after the next login", async () => {
    const me = await customer();
    const salt = randomBytes(16);
    const old = `${salt.toString("hex")}:${scryptSync(PASSWORD, salt, 64).toString("hex")}`;
    const stored = async () => (await rows("SELECT password_hash FROM customers WHERE id=$1", [me.id]))[0].password_hash as string;
    expect(await stored()).toMatch(/^scrypt\$\d+\$\d+\$\d+\$/);
    await pool.query("UPDATE customers SET password_hash=$2 WHERE id=$1", [me.id, old]);
    const login = (password: string) => env.raw("POST", "/v1/auth/login", key(), { email: me.email, password });
    expect((await login("not-the-password")).status).toBe(401);
    expect(await stored()).toBe(old);
    expect((await login(PASSWORD)).status).toBe(200);
    expect(await stored()).toMatch(/^scrypt\$/);
    expect((await login(PASSWORD)).status).toBe(200);
    expect((await login("not-the-password")).status).toBe(401);

    const who = (await env.raw("GET", "/v1/admin/me", owner)).body.email;
    await pool.query("UPDATE admin_users SET password_hash=$2 WHERE email=$1", [who, old]);
    expect((await env.raw("POST", "/v1/admin/login", {}, { email: who, password: PASSWORD })).status).toBe(200);
    expect((await rows("SELECT password_hash FROM admin_users WHERE email=$1", [who]))[0].password_hash).toMatch(/^scrypt\$/);
  });
});

describe("outgoing webhooks", () => {
  it("know every range of addresses that is not the public internet", () => {
    for (const ip of [
      "2001::1",
      "2001:10::1",
      "2001:db8::1",
      "3fff::1",
      "5f00::1",
      "64:ff9b:1::1",
      "fec0::1",
      "::ffff:8.8.8.8",
      "::1",
      "4000::1",
      "192.88.99.1",
    ])
      expect([ip, isPublicAddress(ip)]).toEqual([ip, false]);
    for (const ip of ["2606:4700:4700::1111", "2a00:1450:4001:81b::200e", "2001:4860:4860::8888", "8.8.8.8", "1.1.1.1"])
      expect([ip, isPublicAddress(ip)]).toEqual([ip, true]);
  });
});

it("nothing is sent by the tests above", async () => {
  expect(await deliverDue(pool, { send: async () => undefined })).toBeGreaterThan(0);
  expect(await code(env.shop().products.list())).toBe("OK");
});
