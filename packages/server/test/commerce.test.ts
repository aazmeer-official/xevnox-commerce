import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatMoney, memoryStorage } from "@xevnox/commerce";
import { bestPromotions, computeTotals, diskStorage, type Promotion } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { address, code, type Env, pool, setup } from "./helpers.js";

let env: Env;
beforeAll(async () => {
  env = await setup({ storage: diskStorage({ dir: await mkdtemp(join(tmpdir(), "media-")), publicUrl: "http://media.test" }) });
});
afterAll(() => env.teardown());
const register = async (email: string, c = env.shop()) => {
  await c.auth.register({ email, password: "long-password-1", name: "Customer" });
  return c;
};

describe("catalogue", () => {
  it("searches, filters by tag, price and stock, and hides inactive variants", async () => {
    const mug = await env.admin.products.create({
      title: "Stone Mug",
      slug: "stone-mug",
      description: "Hand thrown clay",
      category: "kitchen",
      tags: ["gift"],
      attributes: { Material: "Clay" },
      status: "active",
      variants: [
        { sku: "MUG-S", title: "Small", price: 1200, stock: 0 },
        { sku: "MUG-L", title: "Large", price: 1800, compareAtPrice: 2400, weightGrams: 400, stock: 3 },
      ],
    });
    const c = env.shop();
    const slugs = async (q: object) => (await c.products.list(q)).items.map((p) => p.slug);
    expect(await slugs({ search: "clay MUG" })).toEqual(["stone-mug"]);
    expect(await slugs({ search: "100%" })).toEqual([]);
    expect(await slugs({ tag: "gift" })).toEqual(["stone-mug"]);
    // Small is cheap but sold out, Large is in stock but costs more: no single variant matches both.
    expect(await slugs({ tag: "gift", maxPrice: 1500, inStock: true })).toEqual([]);
    expect(await slugs({ tag: "gift", maxPrice: 2000, inStock: true })).toEqual(["stone-mug"]);
    expect((await c.categories.list()).find((x) => x.name === "kitchen")).toMatchObject({ name: "kitchen", products: 1, totalProducts: 1 });

    const small = mug.variants[0]!;
    await env.admin.products.updateVariant(small.id, { active: false });
    expect((await c.products.get("stone-mug")).variants.map((v) => v.title)).toEqual(["Large"]);
    expect(await code(c.cart.add(small.id))).toBe("INVALID_PRODUCT_VARIANT");
    const updated = await env.admin.products.addVariant(mug.id, { sku: "MUG-XL", title: "XL", price: 2500, stock: 1 });
    expect(updated.variants.map((v) => v.title)).toEqual(["Small", "Large", "XL"]);
    expect(await code(env.admin.products.addVariant(mug.id, { sku: "MUG-XL", title: "Again", price: 1 }))).toBe("CONFLICT");
  });
  it("patching one field keeps the others", async () => {
    const p = await env.product(1, 500, { tags: ["a"], description: "Keep me" });
    expect(await env.admin.products.update(p.id, { title: "New" })).toMatchObject({
      title: "New",
      tags: ["a"],
      description: "Keep me",
      status: "active",
    });
  });
  it("stores real images only", async () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const { url } = await env.admin.media.upload(png);
    const res = await fetch(env.url + new URL(url).pathname);
    expect([res.status, res.headers.get("content-type"), res.headers.get("cross-origin-resource-policy")]).toEqual([
      200,
      "image/png",
      "cross-origin",
    ]);
    expect(await code(env.admin.media.upload(new TextEncoder().encode("<svg onload=alert(1)>")))).toBe("VALIDATION_ERROR");
    expect((await fetch(`${env.url}/media/..%2f..%2fpackage.json`)).status).toBe(404);
  });
});

describe("cart", () => {
  it("merges the guest cart at login, capped at stock, and follows the customer to another device", async () => {
    const [a, b] = [await env.product(3), await env.product(10)];
    const phone = await register("merge@example.com");
    await phone.cart.add(a.id, 2);
    const laptop = env.shop();
    await laptop.cart.add(a.id, 2);
    await laptop.cart.add(b.id, 1);
    await laptop.auth.login({ email: "merge@example.com", password: "long-password-1" });
    const merged = await laptop.cart.get();
    expect(merged.items.map((i) => [i.productId, i.quantity]).sort()).toEqual(
      [
        [a.id, 3],
        [b.id, 1],
      ].sort(),
    );
    expect((await phone.cart.get()).id).toBe(merged.id);
    // After signing out the browser starts with an empty guest cart.
    await laptop.auth.logout();
    expect((await laptop.cart.get()).items).toEqual([]);
  });
  it("adopts the guest cart when the customer has none, and nobody else can use it", async () => {
    const p = await env.product(5);
    const storage = memoryStorage();
    const c = env.shop(undefined, storage);
    await c.cart.add(p.id);
    const before = (await c.cart.get()).id;
    await register("adopt@example.com", c);
    expect((await c.cart.get()).id).toBe(before);
    const stranger = await register("stranger@example.com");
    const session = await env.raw(
      "POST",
      "/v1/auth/login",
      { "x-api-key": env.keys.publicKey },
      { email: "stranger@example.com", password: "long-password-1" },
    );
    expect(
      (await env.raw("GET", `/v1/carts/${before}`, { "x-api-key": env.keys.publicKey, "x-customer-token": session.body.token })).status,
    ).toBe(404);
    expect((await stranger.cart.get()).id).not.toBe(before);
  });
  it("concurrent logins on two devices leave one active cart", async () => {
    const p = await env.product(50);
    await register("race@example.com");
    const devices = await Promise.all(
      [1, 2, 3, 4].map(async () => {
        const c = env.shop();
        await c.cart.add(p.id, 1);
        return c;
      }),
    );
    await Promise.all(devices.map((d) => d.auth.login({ email: "race@example.com", password: "long-password-1" })));
    const carts = await Promise.all(devices.map((d) => d.cart.get()));
    expect(new Set(carts.map((c) => c.id)).size).toBe(1);
    expect(carts[0]!.items[0]!.quantity).toBe(4);
  });
  it("replaces an expired cart and marks old ones in cleanup", async () => {
    const c = env.shop();
    await c.cart.add((await env.product(1)).id);
    const old = (await c.cart.get()).id;
    await pool.query("UPDATE carts SET expires_at=now() - interval '1 second' WHERE id=$1", [old]);
    expect((await c.cart.get()).id).not.toBe(old);
    await env.worker.runOnce();
    expect((await pool.query("SELECT status FROM carts WHERE id=$1", [old])).rows[0].status).toBe("expired");
  });
  it("cleans up a long backlog in portions", async () => {
    await pool.query("INSERT INTO rate_limits SELECT 'old-'||n, 1, now() - interval '1 day' FROM generate_series(1,4500) n");
    await pool.query("INSERT INTO rate_limits VALUES ('still-needed', 1, now() + interval '1 day')");
    await env.worker.runOnce();
    expect((await pool.query("SELECT key FROM rate_limits WHERE key LIKE 'old-%' OR key='still-needed'")).rows).toEqual([
      { key: "still-needed" },
    ]);
  });
  it("starts a new cart after an order without touching a newer one", async () => {
    const p = await env.product(5);
    const storage = memoryStorage();
    const c = env.shop(undefined, storage);
    await env.buy(c, p.id);
    const done = (await c.checkout.current())!;
    expect(done.status).toBe("completed");
    expect(storage.getItem(`xevnox:${env.keys.publicKey.slice(3, 11)}:cart`)).toBeNull();
    await c.cart.add(p.id, 2);
    await c.payments.verify(done.id); // Looking at the old order again keeps the new cart.
    expect((await c.cart.get()).items[0]!.quantity).toBe(2);
  });
  it("lists abandoned carts of known customers only", async () => {
    await pool.query("UPDATE carts SET updated_at=now() - interval '3 days' WHERE status='active'");
    const carts = await env.admin.customers.abandonedCarts({ idleHours: 48 });
    expect(carts.map((c) => c.email)).toContain("race@example.com");
    expect(carts.every((c) => c.email && c.subtotal > 0)).toBe(true);
  });
});

describe("checkout prices", () => {
  it("quotes exactly what checkout charges and refuses a stale total", async () => {
    const p = await env.product(5, 2000, { variants: [{ sku: "HEAVY", title: "Default", price: 2000, weightGrams: 1300, stock: 5 }] });
    await env.admin.taxes.set({ country: "PK", rateBps: 1700 });
    await env.admin.discounts.create({ code: "QUOTE", type: "percent", value: 15 });
    const byWeight = await env.admin.shipping.create({
      name: "By weight",
      country: "PK",
      price: 100,
      pricePerKg: 50,
      maxWeightGrams: 3000,
    });
    const c = env.shop();
    await c.cart.add(p.id, 2);
    const options = await c.cart.shippingOptions({ country: "PK" });
    expect(options.find((o) => o.id === byWeight.id)?.price).toBe(250); // 2.6 kg counts as 3 kg
    const quote = await c.cart.quote({ country: "PK", shippingMethodId: byWeight.id, couponCode: "quote" });
    expect(quote).toMatchObject({ subtotal: 4000, discount: 600, shipping: 250, tax: 578, total: 4228, couponApplied: true });
    const input = {
      email: "q@example.com",
      shippingAddress: address,
      shippingMethodId: byWeight.id,
      couponCode: "QUOTE",
      expectedTotal: quote.total,
    };
    await env.admin.products.updateVariant(p.variants[0]!.id, { price: 2100 });
    expect(await code(c.checkout.create(input))).toBe("PRICE_CHANGED");
    expect((await env.stock(p.id)).reserved).toBe(0);
    const again = await c.cart.quote({ country: "PK", shippingMethodId: byWeight.id, couponCode: "quote" });
    expect((await c.checkout.create({ ...input, expectedTotal: again.total })).total).toBe(again.total);
    // Too heavy for this method.
    await c.cart.update((await c.cart.get()).items[0]!.id, { quantity: 3 });
    expect((await c.cart.shippingOptions({ country: "PK" })).some((o) => o.id === byWeight.id)).toBe(false);
  });
  it("starting again cancels the previous unfinished checkout and frees its stock", async () => {
    const p = await env.product(1);
    const c = env.shop();
    await c.cart.add(p.id);
    const input = { email: "x@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId };
    const first = await c.checkout.create(input);
    const second = await c.checkout.create(input);
    expect(second.id).not.toBe(first.id);
    expect(await env.stock(p.id)).toMatchObject({ on_hand: 1, reserved: 1 });
  });
});

describe("promotions", () => {
  const promo = (p: Partial<Promotion>): Promotion => ({
    type: "percent",
    value: 10,
    minSubtotal: 0,
    maxDiscount: null,
    expiresAt: null,
    active: true,
    ...p,
  });
  const lines = [
    { unitPrice: 1000, quantity: 2, category: "shoes", tags: ["sale"] },
    { unitPrice: 500, quantity: 1, category: "socks", tags: [] },
  ];
  it("discounts only matching lines", () => {
    expect(computeTotals({ lines, coupon: promo({ category: "shoes", value: 50 }) })).toMatchObject({ discount: 1000, total: 1500 });
    expect(computeTotals({ lines, coupon: promo({ tag: "sale", type: "fixed", value: 9999 }) }).discount).toBe(2000);
    expect(() => computeTotals({ lines, coupon: promo({ category: "hats" }) })).toThrow("does not apply");
    expect(() => computeTotals({ lines, coupon: promo({ category: "socks", minSubtotal: 600 }) })).toThrow("minimum");
    expect(() => computeTotals({ lines, coupon: promo({ startsAt: new Date(Date.now() + 1000) }) })).toThrow("not active");
  });
  it("applies the single best promotion, and combines only those that allow it", () => {
    const [small, big] = [promo({ value: 10 }), promo({ value: 30 })];
    const best = (coupon: Promotion | null, automatic: Promotion[]) => bestPromotions({ lines }, coupon, automatic);
    expect(best(small, [big]).promotions).toEqual([big]);
    expect(best(big, [small]).promotions).toEqual([big]);
    expect(best(small, [promo({ value: 10 })]).promotions[0]).toBe(small);
    expect(best(null, [promo({ category: "hats" })]).promotions).toEqual([]);
    expect(() => best(promo({ active: false }), [big])).toThrow("not active");
    // 2500: first 10% (250), then 500 off what is left.
    const [a, b] = [promo({ value: 10, combinable: true }), promo({ type: "fixed", value: 500, combinable: true })];
    expect(best(a, [b]).result).toMatchObject({ discount: 750, total: 1750 });
    expect(best(a, [promo({ type: "fixed", value: 500 })]).result.discount).toBe(500);
    // A strong promotion that stands alone still wins over a weak combination.
    expect(best(a, [b, promo({ value: 50 })]).result.discount).toBe(1250);
  });
  it("enforces per-customer limits and expiry through the API", async () => {
    await env.admin.discounts.create({ code: "ONEEACH", type: "fixed", value: 100, perCustomerLimit: 1 });
    await env.admin.discounts.create({ code: "OLD", type: "fixed", value: 100, expiresAt: "2020-01-01T00:00:00Z" });
    const p = await env.product(10);
    expect((await env.buy(env.shop(), p.id, 1, { couponCode: "ONEEACH", email: "one@example.com" })).discount).toBe(100);
    const again = env.shop();
    await again.cart.add(p.id);
    const input = { shippingAddress: address, shippingMethodId: env.shippingMethodId };
    expect(await code(again.checkout.create({ ...input, email: "ONE@example.com", couponCode: "ONEEACH" }))).toBe("INVALID_COUPON");
    expect(await code(again.checkout.create({ ...input, email: "two@example.com", couponCode: "OLD" }))).toBe("INVALID_COUPON");
    expect(await code(again.checkout.create({ ...input, email: "two@example.com", couponCode: "ONEEACH" }))).toBe("OK");
  });
  it("applies automatic promotions without a code", async () => {
    await env.admin.discounts.create({ automatic: true, title: "Clearance", type: "percent", value: 20, tag: "clearance" });
    expect(await code(env.admin.discounts.create({ automatic: true, title: "Bad", type: "percent", value: 5, usageLimit: 1 }))).toBe(
      "VALIDATION_ERROR",
    );
    const c = env.shop();
    await c.cart.add((await env.product(5, 1000, { tags: ["clearance"] })).id);
    expect(await c.cart.quote()).toMatchObject({ discount: 200, discountLabel: "Clearance", couponApplied: false });
  });
});

describe("shipments", () => {
  it("follows the allowed steps and keeps the order in sync", async () => {
    const order = await env.buy(env.shop(), (await env.product(5)).id);
    expect(await code(env.admin.orders.updateShipment(order.id, { status: "delivered" }))).toBe("NOT_FOUND");
    const shipped = await env.admin.orders.ship(order.id, {
      carrier: "TCS",
      trackingNumber: "T-1",
      trackingUrl: "https://example.com/T-1",
    });
    expect(shipped).toMatchObject({ fulfillmentStatus: "shipped", trackingNumber: "T-1", shipment: { carrier: "TCS", status: "shipped" } });
    expect(await code(env.admin.orders.ship(order.id))).toBe("INVALID_STATE_TRANSITION");
    await env.admin.orders.updateShipment(order.id, { status: "in_transit" });
    expect((await env.admin.orders.updateShipment(order.id, { status: "delivered" })).fulfillmentStatus).toBe("delivered");
    expect(await code(env.admin.orders.updateShipment(order.id, { status: "in_transit" }))).toBe("INVALID_STATE_TRANSITION");
  });
});

describe("customer account", () => {
  it("manages addresses with exactly one default", async () => {
    const c = await register("addr@example.com");
    const first = await c.customers.addresses.create({ address });
    const second = await c.customers.addresses.create({ address: { ...address, city: "Karachi" }, isDefault: true });
    expect((await c.customers.addresses.list()).map((a) => [a.id, a.isDefault])).toEqual([
      [second.id, true],
      [first.id, false],
    ]);
    await c.customers.addresses.update(first.id, { address: { ...address, city: "Multan" } });
    const other = await register("addr2@example.com");
    expect(await code(other.customers.addresses.remove(first.id))).toBe("NOT_FOUND");
    expect(await code(other.customers.addresses.update(first.id, { address }))).toBe("NOT_FOUND");
    await c.customers.addresses.remove(first.id);
    expect(await c.customers.addresses.list()).toHaveLength(1);
  });
  it("changes the password and signs out other devices", async () => {
    const [a, b] = [await register("pw@example.com"), env.shop()];
    await b.auth.login({ email: "pw@example.com", password: "long-password-1" });
    expect(await code(a.customers.update({ newPassword: "long-password-2", currentPassword: "nope" }))).toBe("FORBIDDEN");
    expect((await a.customers.update({ name: "Renamed", newPassword: "long-password-2", currentPassword: "long-password-1" })).name).toBe(
      "Renamed",
    );
    expect(await code(a.customers.me())).toBe("OK");
    expect(await code(b.customers.me())).toBe("UNAUTHORIZED");
  });
  it("deletes the account but keeps anonymous order totals", async () => {
    const c = await register("gone@example.com");
    const order = await env.buy(c, (await env.product(5)).id, 1, { email: "gone@example.com" });
    expect(await code(c.customers.deleteAccount("long-password-1"))).toBe("CONFLICT");
    await env.admin.orders.ship(order.id);
    expect(await code(c.customers.deleteAccount("wrong"))).toBe("FORBIDDEN");
    expect(await code(c.customers.deleteAccount("long-password-1"))).toBe("OK");
    expect(await env.admin.orders.get(order.id)).toMatchObject({
      total: order.total,
      email: "deleted@account.invalid",
      customerId: null,
      shippingAddress: {},
    });
    for (const table of ["customers", "orders", "checkouts", "emails", "events"]) {
      const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${table} t WHERE t::text LIKE '%gone@example.com%'`);
      expect([table, rows[0].n]).toEqual([table, 0]);
    }
    expect(await code(env.admin.payments.refund(order.paymentId, { amount: 1 }, "after-delete"))).toBe("OK");
  });
});

describe("orders and money", () => {
  it("numbers orders per store without gaps under load", async () => {
    const p = await env.product(20);
    const orders = await Promise.all([1, 2, 3, 4, 5].map(() => env.buy(env.shop(), p.id)));
    const numbers = orders.map((o) => o.number).sort((a, b) => a - b);
    expect(numbers.map((x) => x - numbers[0]!)).toEqual([0, 1, 2, 3, 4]);
  });
  it("formats currencies with the right decimals", () => {
    expect(
      [formatMoney(1999, "usd"), formatMoney(500, "jpy"), formatMoney(250000, "pkr"), formatMoney(250050, "pkr")].map((x) =>
        x.replace("\u00a0", " "),
      ),
    ).toEqual(["$19.99", "¥500", "PKR 2,500", "PKR 2,500.50"]);
  });
});
