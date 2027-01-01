import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAdmin } from "@xevnox/commerce/admin";
import { verifyWebhook } from "@xevnox/commerce/webhooks";
import {
  buildApp,
  checkIntegrity,
  createAdminUser,
  createStore,
  definePlugin,
  deliverDue,
  deliverWebhooks,
  diskStorage,
  type EmailMessage,
  returnValue,
} from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { address, code, type Env, pool, receiver, setup } from "./helpers.js";

let env: Env;
const inbox: EmailMessage[] = [];
const seen: { plugin: string; type: string; data: any }[] = [];
const outside = { tax: "up" as "up" | "down", search: [] as string[] | Error };
const watcher = (name: string, permissions: ("events:read" | "customer-data" | "checkout:validate")[]) =>
  definePlugin({
    name,
    version: "1.0.0",
    permissions,
    config: z.object({}),
    setup(ctx) {
      ctx.on("order.paid", (e) => void seen.push({ plugin: name, type: e.type, data: e.data }));
      if (permissions.includes("checkout:validate"))
        ctx.addCheckoutValidator((c) => void seen.push({ plugin: name, type: "checkout", data: c }));
    },
  });
beforeAll(async () => {
  env = await setup({
    publicUrl: "https://api.example.com",
    storage: diskStorage({ dir: await mkdtemp(join(tmpdir(), "xev-")), publicUrl: "https://api.example.com" }),
    metricsToken: "metrics-token-for-tests",
    plugins: [
      watcher("curious", ["events:read", "checkout:validate"])({}),
      watcher("trusted", ["events:read", "checkout:validate", "customer-data"])({}),
    ],
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(async () => {
  expect(await checkIntegrity(pool)).toEqual([]);
  await env.teardown();
});
const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
const flush = async () => {
  while (await deliverDue(pool, { send: async (m) => void inbox.push(m) }));
};
const mailTo = (to: string, subject: RegExp) => [...inbox].reverse().find((m) => m.to === to && subject.test(m.subject));
const base = () => ({ email: "f@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
async function customer(name = "Aisha Khan") {
  const c = env.shop();
  const email = `c${Math.random().toString(36).slice(2)}@example.com`;
  await c.auth.register({ email, password: "long-password-1", name });
  return Object.assign(c, { email });
}
async function deliver(orderId: string) {
  await env.admin.orders.ship(orderId, { carrier: "TCS", trackingNumber: "T1" });
  return env.admin.orders.updateShipment(orderId, { status: "delivered" });
}

describe("catalogue", () => {
  it("collections keep the store's order, and hide drafts and inactive collections", async () => {
    const [a, b, c] = [await env.product(1), await env.product(1), await env.product(1, 1000, { status: "draft" })];
    const { id } = await env.admin.collections.create({ title: "Eid", slug: "eid", description: "For the day" });
    await env.admin.collections.setProducts(id, [b.id, a.id, c.id]);
    const shop = env.shop();
    expect(await shop.collections.list()).toMatchObject([{ slug: "eid", products: 2 }]);
    expect((await shop.products.list({ collection: "eid" })).items.map((p) => p.id)).toEqual([b.id, a.id]);
    expect((await shop.products.related(a.id)).map((p) => p.id)).toEqual([b.id]);
    expect(await code(env.admin.collections.setProducts(id, ["prod_other"]))).toBe("PRODUCT_NOT_FOUND");
    await env.admin.collections.update(id, { active: false });
    expect(await shop.collections.list()).toEqual([]);
    expect((await shop.products.list({ collection: "eid" })).total).toBe(0);
    expect(await code(shop.collections.get("eid"))).toBe("NOT_FOUND");
    await env.admin.collections.remove(id);
  });
  it("keeps staff fields away from shoppers, and finds products by SKU and barcode", async () => {
    const p = await env.admin.products.create({
      title: "Kettle",
      slug: "kettle",
      status: "active",
      featured: true,
      seoTitle: "Steel kettle",
      metadata: { supplier: "secret supplier" },
      taxClass: "reduced",
      variants: [
        { sku: "KTL-1", title: "Default", price: 3000, stock: 2, barcode: "8964000123457", lengthMm: 200, widthMm: 150, heightMm: 250 },
      ],
    });
    const shown = await env.shop().products.get("kettle");
    expect(shown).toMatchObject({ featured: true, seoTitle: "Steel kettle", rating: { average: null, count: 0 } });
    expect(JSON.stringify(shown)).not.toMatch(/secret supplier|onHand|lengthMm|taxClass/);
    for (const search of ["ktl-1", "8964000123457"])
      expect((await env.shop().products.list({ search })).items.map((x) => x.id)).toEqual([p.id]);
    expect((await env.shop().products.list({ featured: true })).items.map((x) => x.id)).toEqual([p.id]);
  });
  it("is found by its newest texts and numbers, whoever changed them", async () => {
    const find = async (search: string) => (await env.shop().products.list({ search })).items.map((x) => x.slug);
    const p = await env.admin.products.create({
      title: "Zephyr lamp",
      slug: "zephyr",
      status: "active",
      category: "Lighting",
      tags: ["brass"],
      description: "Hangs over a table",
      variants: [{ sku: "ZPH-1", title: "Default", price: 3000, stock: 2 }],
    });
    // Parts of words, any case, any order, and across title, category, tags, description and SKU.
    for (const words of ["zephyr", "ephy", "LAMP zeph", "lighting brass", "table zph-1", "z"])
      expect([words, await find(words)]).toEqual([words, ["zephyr"]]);
    for (const words of ["zephyr sofa", "%", "z_phyr", "zephyrlamp"]) expect([words, await find(words)]).toEqual([words, []]);
    await env.admin.products.update(p.id, { title: "Monsoon lamp", tags: ["copper"] });
    await env.admin.products.updateVariant(p.variants[0]!.id, { sku: "MNS-1", barcode: "4006381333931" });
    await env.admin.products.addVariant(p.id, { sku: "MNS-BIG", title: "Big", price: 5000 });
    for (const words of ["monsoon", "copper", "mns-1", "4006381333931", "mns-big"])
      expect([words, await find(words)]).toEqual([words, ["zephyr"]]);
    for (const words of ["zephyr", "brass", "zph-1"]) expect([words, await find(words)]).toEqual([words, []]);
    // Also when somebody works on the database directly, for example to import products.
    await pool.query("UPDATE products SET description='Ships from Multan' WHERE id=$1", [p.id]);
    await pool.query("UPDATE variants SET sku='OTHER-BIG' WHERE sku='MNS-BIG'");
    expect([await find("multan"), await find("other-big"), await find("mns-big")]).toEqual([["zephyr"], ["zephyr"], []]);
    // Selling must not touch the product row, or every order would wait for it.
    const version = async () => (await rows("SELECT xmin::text FROM products WHERE id=$1", [p.id]))[0].xmin;
    const before = await version();
    await env.buy(env.shop(), p.variants[0]!.id);
    expect(await version()).toBe(before);
  });
  it("deletes only what nobody bought", async () => {
    const [unused, sold] = [await env.product(3), await env.product(3)];
    await env.shop().cart.add(unused.id);
    await env.buy(env.shop(), sold.id);
    await env.admin.products.remove(unused.id);
    expect(await code(env.admin.products.get(unused.id))).toBe("PRODUCT_NOT_FOUND");
    expect(await code(env.admin.products.remove(sold.id))).toBe("CONFLICT");
    const c = env.shop();
    const open = await env.product(3);
    await c.cart.add(open.id);
    await c.checkout.create(base());
    expect(await code(env.admin.products.remove(open.id))).toBe("CONFLICT");
  });
});

describe("files for sale", () => {
  it("are private, limited, and need neither shipping nor stock", async () => {
    const p = await env.admin.products.create({
      title: "Pattern",
      slug: "pattern",
      kind: "digital",
      status: "active",
      variants: [{ sku: "PDF", title: "Default", price: 900 }],
    });
    const file = await env.admin.products.addFile(p.variants[0]!.id, '../"evil"\n.pdf', new TextEncoder().encode("the pattern"));
    expect(file.filename).toBe("__evil__.pdf");
    expect(await code(env.admin.products.addFile((await env.product(1)).variants[0]!.id, "x.pdf", new Uint8Array([1])))).toBe(
      "VALIDATION_ERROR",
    );
    const c = await customer();
    await c.cart.add(p.id);
    expect((await c.cart.get()).requiresShipping).toBe(false);
    const checkout = await c.checkout.create({ email: c.email });
    expect(checkout).toMatchObject({ total: 900, shipping: 0 });
    await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
    await c.payments.mockComplete(checkout.id);
    const order = (await c.payments.verify(checkout.id)).order!;
    const [d] = (await c.orders.get(order.id)).downloads;
    expect(d).toMatchObject({ filename: "__evil__.pdf", remaining: 5 });
    expect(await (await c.orders.download(order.id, d!.id)).text()).toBe("the pattern");
    // The address in the email works by itself, as a download, until it is used up.
    await flush();
    const link = mailTo(c.email, /confirmed/)!.text.match(/https:\/\/api\.example\.com(\S+)/)![1]!;
    const res = await fetch(env.url + link);
    expect([res.status, res.headers.get("content-disposition"), res.headers.get("x-content-type-options")]).toEqual([
      200,
      "attachment; filename*=UTF-8''__evil__.pdf",
      "nosniff",
    ]);
    const rest = await Promise.all([1, 2, 3, 4, 5].map(() => fetch(env.url + link).then((r) => r.status)));
    expect(rest.sort()).toEqual([200, 200, 200, 404, 404]);
    expect((await fetch(`${env.url}/media/${file.id}`)).status).toBe(404);
    expect(await code((await customer()).orders.download(order.id, d!.id))).toBe("ORDER_NOT_FOUND");
    await env.admin.products.removeFile(file.id);
  });
  it("are taxed where the customer lives, and the tax cannot be avoided by leaving the country out", async () => {
    const p = await env.admin.products.create({
      title: "Plan",
      slug: "plan",
      kind: "digital",
      status: "active",
      variants: [{ sku: "PLAN", title: "Default", price: 1000 }],
    });
    await env.admin.taxes.set({ country: "NO", rateBps: 2500, name: "MVA" });
    await env.admin.taxes.set({ country: "NO", region: "Svalbard", rateBps: 0, name: "MVA" });
    const c = env.shop();
    await c.cart.add(p.id);
    const email = "norway@example.com";
    expect(await code(c.checkout.create({ email }))).toBe("VALIDATION_ERROR");
    const quote = await c.cart.quote({ country: "NO" });
    const checkout = await c.checkout.create({ email, country: "NO", expectedTotal: quote.total });
    expect(checkout).toMatchObject({ total: 1250, tax: 250, billingAddress: null, taxLines: [{ name: "MVA", amount: 250 }] });
    expect((await c.checkout.update(checkout.id, { region: "Svalbard", country: "NO" })).total).toBe(1000);
    expect((await c.checkout.update(checkout.id, { country: "NO" })).total).toBe(1250);
    await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
    await c.payments.mockComplete(checkout.id);
    const { order } = await c.payments.verify(checkout.id);
    expect(await env.admin.orders.get(order!.id)).toMatchObject({ tax: 250, billingAddress: null, shippingAddress: null });
    expect((await env.admin.reports.get("taxes")).rows).toContainEqual(
      expect.objectContaining({ country: "NO", name: "MVA", taxable: 1000, tax: 250 }),
    );
    // Who does not pay tax does not have to say where they live.
    const exempt = await customer();
    await env.admin.customers.update((await exempt.customers.me()).id, { taxExempt: true });
    await exempt.cart.add(p.id);
    expect((await exempt.checkout.create({ email: exempt.email })).total).toBe(1000);
    for (const key of [{ country: "NO" }, { country: "NO", region: "Svalbard" }]) await env.admin.taxes.remove(key);
  });
});

describe("a customer who comes back from the payment page", () => {
  it("still finds their own goods, coupon and gift card, while nobody else can take them", async () => {
    const [p, other] = [await env.product(3), await env.product(3)];
    const card = (await env.admin.giftCards.create({ amount: 500 }))[0]!;
    await env.admin.discounts.create({ code: "ONCE", type: "fixed", value: 100, perCustomerLimit: 1, usageLimit: 1 });
    const c = env.shop();
    await c.cart.add(p.id, 3);
    const input = { ...base(), couponCode: "ONCE", giftCards: [card.code] };
    const preview = {
      country: "PK",
      shippingMethodId: env.shippingMethodId,
      couponCode: "ONCE",
      giftCards: [card.code],
      email: input.email,
    };
    const first = await c.checkout.create(input);
    await c.payments.create({ checkoutId: first.id, provider: "mock" });
    // All three pieces, the only use of the coupon and the whole gift card are held by this checkout now.
    const cart = await c.cart.get();
    expect(cart.items[0]).toMatchObject({ available: 3, purchasable: true });
    expect(await c.cart.quote(preview)).toMatchObject({
      total: first.total,
      amountDue: first.amountDue,
      giftCards: [{ balance: 500, amount: 500 }],
    });
    const stranger = env.shop();
    expect(await code(stranger.cart.add(p.id))).toBe("INSUFFICIENT_STOCK");
    await stranger.cart.add(other.id);
    expect(await code(stranger.cart.quote(preview))).toBe("INVALID_COUPON");
    expect((await stranger.cart.quote({ giftCards: [card.code] })).giftCards).toMatchObject([{ balance: 0, amount: 0 }]);
    expect(await c.giftCards.balance(card.code)).toMatchObject({ balance: 0, held: 500 });

    expect(await code(c.cart.update(cart.items[0]!.id, { quantity: 4 }))).toBe("INSUFFICIENT_STOCK");
    await c.cart.update(cart.items[0]!.id, { quantity: 2 });
    const second = await c.checkout.create(input);
    expect(second.total).toBe(2100);
    expect(await rows("SELECT status FROM checkouts WHERE id=$1", [first.id])).toEqual([{ status: "cancelled" }]);
    // The checkout already uses the coupon. Changing something else must not count that as a second use.
    expect((await c.checkout.update(second.id, { note: "Ring twice" })).total).toBe(2100);
    await c.payments.create({ checkoutId: second.id, provider: "mock" });
    await c.payments.mockComplete(second.id);
    expect((await c.payments.verify(second.id)).status).toBe("completed");
    expect((await env.admin.products.get(p.id)).variants[0]).toMatchObject({ onHand: 1, reserved: 0 });
    expect(await code(c.giftCards.balance(card.code))).toBe("OK");
    expect(await c.giftCards.balance(card.code)).toMatchObject({ balance: 0, held: 0 });
  });
});

describe("a whole address where only a destination is asked for", () => {
  it("is accepted by the SDK, and only the destination is sent", async () => {
    const p = await env.product(3);
    const c = env.shop();
    await c.cart.add(p.id);
    const [option] = await c.cart.shippingOptions(address);
    expect((await c.cart.quote({ ...address, shippingMethodId: option!.id })).shipping).toBe(option!.price);
  });
});

describe("stock in several places", () => {
  it("sells from the first location, restocks where it came from and never loses a unit", async () => {
    const p = await env.product(3);
    const v = p.variants[0]!.id;
    const second = (await env.admin.locations.create({ name: "Karachi", priority: 1 })).id;
    await env.admin.inventory.adjust(v, { delta: 4, reason: "delivery", locationId: second });
    const where = async () => Object.fromEntries((await env.admin.inventory.levels(v)).map((l) => [l.name, l.onHand]));
    expect(await where()).toEqual({ Main: 3, Karachi: 4 });
    const order = await env.buy(env.shop(), p.id, 5);
    expect(await where()).toEqual({ Main: 0, Karachi: 2 });
    await env.admin.orders.update(order.id, { status: "cancelled" });
    expect(await where()).toEqual({ Main: 3, Karachi: 4 });
    const main = (await env.admin.locations.list()).find((l) => l.name === "Main")!;
    await env.admin.inventory.transfer({ variantId: v, from: second, to: main.id, quantity: 4 });
    expect(await where()).toEqual({ Main: 7, Karachi: 0 });
    expect(await code(env.admin.inventory.transfer({ variantId: v, from: second, to: main.id, quantity: 1 }))).toBe("INSUFFICIENT_STOCK");
    expect(await code(env.admin.inventory.adjust(v, { delta: -1, reason: "x", locationId: second }))).toBe("INSUFFICIENT_STOCK");
    expect((await env.stock(p.id)).on_hand).toBe(7);
    await env.admin.locations.update(second, { active: false });
    expect(await code(env.admin.locations.update(main.id, { active: false }))).toBe("CONFLICT");
  });
  it("cannot move or remove what customers have reserved", async () => {
    const p = await env.product(2);
    const c = env.shop();
    await c.cart.add(p.id, 2);
    const checkout = await c.checkout.create(base());
    expect(await code(env.admin.inventory.adjust(p.variants[0]!.id, { delta: -1, reason: "broken" }))).toBe("INSUFFICIENT_STOCK");
    await c.checkout.cancel(checkout.id);
  });
  it("warns once when stock gets low", async () => {
    await env.admin.settings.update({ alertEmail: "shop@example.com", lowStockThreshold: 2 });
    const p = await env.product(5);
    for (const quantity of [2, 1, 1]) await env.buy(env.shop(), p.id, quantity); // 3, 2, 1 left
    await flush();
    expect(inbox.filter((m) => m.to === "shop@example.com" && m.subject === `Low stock: ${p.title}`)).toHaveLength(1);
    expect(
      (await rows("SELECT payload FROM events WHERE type='inventory.low_stock' AND payload->>'productId'=$1", [p.id])).map(
        (e) => e.payload.onHand,
      ),
    ).toEqual([2]);
    await env.admin.settings.update({ alertEmail: null, lowStockThreshold: 5 });
  });
});

describe("shipping zones and taxes", () => {
  it("offers a method by region, and the rest of the world only where nothing else matches", async () => {
    const other = await createStore(pool, "Zones");
    const admin = createAdmin({ apiUrl: env.url, secretKey: other.secretKey });
    const zone = async (name: string, countries: string[], extra: object, price: number) => {
      const { id } = await admin.shipping.createZone({ name, countries, ...extra });
      return (await admin.shipping.create({ name, zoneId: id, price })).id;
    };
    const riyadh = await zone("Riyadh", ["SA"], { regions: ["Riyadh"] }, 100);
    await zone("Kingdom", ["SA"], {}, 300);
    await zone("World", ["*"], { fallback: true }, 900);
    const shirt = await admin.products.create({
      title: "Shirt",
      slug: "shirt",
      status: "active",
      variants: [{ sku: "S", title: "Default", price: 1000, stock: 5 }],
    });
    const c = env.shop(other.publicKey);
    await c.cart.add(shirt.id);
    const names = async (to: { country: string; region?: string }) => (await c.cart.shippingOptions(to)).map((o) => o.name);
    expect(await names({ country: "SA", region: "riyadh" })).toEqual(["Riyadh", "Kingdom"]);
    expect(await names({ country: "SA", region: "Mecca" })).toEqual(["Kingdom"]);
    expect(await names({ country: "FR" })).toEqual(["World"]);
    expect(await code(c.cart.quote({ country: "SA", region: "Mecca", shippingMethodId: riyadh }))).toBe("SHIPPING_UNAVAILABLE");
    // Methods of one store cannot be put into the zone of another.
    expect(await code(env.admin.shipping.create({ name: "x", price: 1, zoneId: (await admin.settings.get()).shippingZones[0]!.id }))).toBe(
      "NOT_FOUND",
    );
  });
  it("taxes by region and class, also on shipping, and not at all for exempt customers", async () => {
    for (const t of [
      { country: "US", rateBps: 500, name: "State" },
      { country: "US", region: "CA", rateBps: 725, name: "California", appliesToShipping: true },
      { country: "US", taxClass: "books", rateBps: 0, name: "Books" },
    ])
      await env.admin.taxes.set(t);
    const [shirt, book] = [await env.product(9, 1000), await env.product(9, 2000, { taxClass: "books" })];
    const c = await customer();
    await c.cart.add(shirt.id);
    await c.cart.add(book.id);
    const quote = (region?: string) => c.cart.quote({ country: "US", region, shippingMethodId: env.shippingMethodId });
    expect(await quote()).toMatchObject({ tax: 50, taxLines: [{ name: "State", taxable: 1000, amount: 50 }] });
    // 7.25% of 1000 is 72.5 and of 200 shipping is 14.5; each line is rounded by itself.
    expect(await quote("ca")).toMatchObject({
      tax: 88,
      taxLines: [
        { name: "California", amount: 73 },
        { name: "California", amount: 15, shipping: true },
      ],
    });
    const me = await c.customers.me();
    await env.admin.customers.update(me.id, { taxExempt: true });
    expect((await quote("CA")).tax).toBe(0);
    await env.admin.taxes.remove({ country: "US", region: "CA" });
    await env.admin.taxes.remove({ country: "US" });
    await env.admin.taxes.remove({ country: "US", taxClass: "books" });
  });
});

describe("promotions", () => {
  it("can be limited to products and stacked only when every one of them allows it", async () => {
    const [a, b] = [await env.product(9, 1000), await env.product(9, 2000)];
    await env.admin.discounts.create({ code: "ONLYA", type: "percent", value: 50, productIds: [a.id] });
    const extra = await env.admin.discounts.create({ title: "Member bonus", automatic: true, type: "fixed", value: 100, combinable: true });
    await env.admin.discounts.create({ code: "TEN", type: "percent", value: 10, combinable: true });
    const c = env.shop();
    await c.cart.add(a.id);
    await c.cart.add(b.id);
    expect(await c.cart.quote({ couponCode: "ONLYA" })).toMatchObject({ discount: 500, discounts: [{ label: "ONLYA", amount: 500 }] });
    expect(await c.cart.quote({ couponCode: "TEN" })).toMatchObject({
      discount: 400,
      discountLabel: "TEN, Member bonus",
      couponApplied: true,
    });
    const order = await (async () => {
      const k = await c.checkout.create({ ...base(), couponCode: "TEN" });
      await c.payments.create({ checkoutId: k.id, provider: "mock" });
      await c.payments.mockComplete(k.id);
      return env.admin.orders.get((await c.payments.verify(k.id)).order!.id);
    })();
    // Every line knows its share, and the shares add up.
    expect(order.items.reduce((n, i) => n + i.discount, 0)).toBe(400);
    expect((await env.admin.discounts.list()).find((d) => d.code === "TEN")!.used).toBe(1);
    expect(await code(env.admin.discounts.remove(extra.id))).toBe("CONFLICT");
    await env.admin.discounts.update(extra.id, { active: false });
    const unused = await env.admin.discounts.create({ code: "UNUSED", type: "fixed", value: 1 });
    await env.admin.discounts.remove(unused.id);
    expect(await code(env.admin.discounts.update(unused.id, { active: true }))).toBe("NOT_FOUND");
  });
});

describe("returns", () => {
  it("refunds exactly what the items cost, one by one, and never more", () => {
    const line = { unitPrice: 333, quantity: 3, discount: 100, tax: 45 }; // Paid: 944
    const steps = [0, 1, 2].map((before) => returnValue(line, before, 1, false));
    expect(steps.reduce((a, b) => a + b, 0)).toBe(944);
    expect(returnValue(line, 0, 3, false)).toBe(944);
    expect(returnValue(line, 0, 3, true)).toBe(899);
  });
  it("goes from request to refund, with restock and emails", async () => {
    await env.admin.discounts.create({ code: "RET", type: "fixed", value: 300 });
    const p = await env.product(10, 1000);
    const c = await customer();
    await c.cart.add(p.id, 3);
    const k = await c.checkout.create({ ...base(), email: c.email, couponCode: "RET" }); // 3000 - 300 + 200
    await c.payments.create({ checkoutId: k.id, provider: "mock" });
    await c.payments.mockComplete(k.id);
    const order = await c.orders.get((await c.payments.verify(k.id)).order!.id);
    const item = order.items[0]!;
    const ask = (quantity: number) =>
      c.orders.requestReturn(order.id, { items: [{ orderItemId: item.id, quantity }], reason: "Too small" });
    expect(await code(ask(1))).toBe("RETURN_NOT_ALLOWED"); // Not shipped yet.
    await deliver(order.id);
    expect(await code(ask(4))).toBe("RETURN_NOT_ALLOWED");
    const r = await ask(2);
    expect(r).toMatchObject({ status: "requested", number: expect.any(Number), items: [{ quantity: 2 }] });
    expect(await code(ask(2))).toBe("RETURN_NOT_ALLOWED"); // Only one left.
    expect(await code(env.admin.returns.receive(r.id))).toBe("INVALID_STATE_TRANSITION");
    await env.admin.returns.decide(r.id, { decision: "approved", note: "Use the box" });
    await env.admin.returns.receive(r.id, { restock: [item.id] });
    expect((await env.stock(p.id)).on_hand).toBe(9);
    expect((await env.admin.returns.get(r.id)).suggestedRefund).toBe(1800); // 2 x 900
    const done = await Promise.all([1, 2, 3].map(() => code(env.admin.returns.refund(r.id))));
    expect(done).toContain("OK");
    expect(await env.admin.orders.get(order.id)).toMatchObject({
      refunded: 1800,
      paymentStatus: "partially_refunded",
      status: "confirmed",
    });
    expect((await c.orders.get(order.id)).returns).toMatchObject([{ status: "refunded", refundAmount: 1800 }]);
    await flush();
    expect(
      inbox.filter((m) => m.to === c.email && m.subject.startsWith(`Return #${r.number}`)).map((m) => m.subject.split(": ")[1]),
    ).toEqual(["We received your request", "Approved", "We have your items", "Refunded"]);
    // The last one is worth the rest, and can be refused.
    const last = await ask(1);
    await env.admin.returns.decide(last.id, { decision: "rejected", note: "Worn" });
    expect((await c.orders.get(order.id)).returns.map((x) => x.status).sort()).toEqual(["refunded", "rejected"]);
    expect((await ask(1)).status).toBe("requested"); // A rejected one does not count.
  });
  it("can be finished when part of the money, or all of it, has already gone back", async () => {
    const received = async (refunded: number) => {
      const c = await customer();
      const order = await env.buy(c, (await env.product(3, 1000)).id, 2, { email: c.email }); // 2000 + 200
      await deliver(order.id);
      const r = await env.admin.returns.create(order.id, {
        items: [{ orderItemId: order.items[0]!.id, quantity: 2 }],
        reason: "Too small",
      });
      await env.admin.returns.decide(r.id, { decision: "approved" });
      await env.admin.returns.receive(r.id);
      await env.admin.orders.refund(order.id, { amount: refunded, reason: "Goodwill" }, `goodwill-${r.id}`);
      return { c, order, r };
    };
    const part = await received(1500);
    expect(await code(env.admin.returns.refund(part.r.id, { amount: 2000 }))).toBe("VALIDATION_ERROR");
    expect((await env.admin.returns.get(part.r.id)).suggestedRefund).toBe(700); // All that is left.
    expect((await env.admin.returns.refund(part.r.id)).return).toMatchObject({ status: "refunded", refundAmount: 700 });
    expect((await env.admin.orders.get(part.order.id)).paymentStatus).toBe("refunded");

    const all = await received(2200);
    expect(await code(env.admin.returns.refund(all.r.id))).toBe("VALIDATION_ERROR");
    const closed = await env.admin.returns.refund(all.r.id, { amount: 0 });
    expect(closed).toMatchObject({ return: { status: "refunded", refundAmount: 0 }, refund: null, order: { refunded: 2200 } });
    expect(await code(env.admin.returns.refund(all.r.id, { amount: 0 }))).toBe("INVALID_STATE_TRANSITION");
    await flush();
    const mails = inbox.filter((m) => m.to === all.c.email && m.subject === `Return #${all.r.number}: Finished`);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.text).not.toContain("on its way");
  });
  it("pays once when several people press the button at the same moment, with or without an amount", async () => {
    for (const amounts of [[300, 400, 500], Array(6).fill(undefined), Array(6).fill(undefined), [undefined, 0, 700]]) {
      const c = await customer();
      const order = await env.buy(c, (await env.product(9, 1000)).id, 3, { email: c.email }); // 3000 + 200
      await deliver(order.id);
      const r = await env.admin.returns.create(order.id, {
        items: [{ orderItemId: order.items[0]!.id, quantity: 1 }],
        reason: "Too small",
      });
      await env.admin.returns.decide(r.id, { decision: "approved" });
      await env.admin.returns.receive(r.id);
      await Promise.all(amounts.map((amount) => code(env.admin.returns.refund(r.id, amount === undefined ? {} : { amount }))));
      const after = await env.admin.returns.get(r.id);
      expect(after.status).toBe("refunded");
      expect(amounts.map((a) => a ?? 1000)).toContain(after.refundAmount);
      expect((await env.admin.orders.get(order.id)).refunded).toBe(after.refundAmount);
    }
  });
  it("keeps to the window for customers but not for staff, and belongs to one customer", async () => {
    const c = await customer();
    const order = await env.buy(c, (await env.product(3)).id, 1, { email: c.email });
    await deliver(order.id);
    await pool.query("UPDATE shipments SET updated_at=now() - interval '31 days' WHERE order_id=$1", [order.id]);
    const input = { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Late" };
    expect(await code(c.orders.requestReturn(order.id, input))).toBe("RETURN_NOT_ALLOWED");
    expect(await code((await customer()).orders.requestReturn(order.id, input))).toBe("ORDER_NOT_FOUND");
    const r = await env.admin.returns.create(order.id, input);
    const other = createAdmin({ apiUrl: env.url, secretKey: (await createStore(pool, "Elsewhere")).secretKey });
    expect([
      await code(other.returns.get(r.id)),
      await code(other.returns.decide(r.id, { decision: "approved" })),
      await code(other.returns.refund(r.id)),
    ]).toEqual(["NOT_FOUND", "NOT_FOUND", "NOT_FOUND"]);
    expect((await c.orders.cancelReturn(order.id, r.id)).status).toBe("cancelled");
  });
});

describe("reviews", () => {
  it("come from buyers only, are checked first, and change the rating", async () => {
    const p = await env.product(9);
    const [buyer, stranger] = [await customer("Bilal Ahmed"), await customer()];
    const order = await env.buy(buyer, p.id, 1, { email: buyer.email });
    expect(await code(buyer.products.review(p.id, { rating: 5 }))).toBe("FORBIDDEN"); // Not sent yet.
    await deliver(order.id);
    expect(await code(stranger.products.review(p.id, { rating: 1 }))).toBe("FORBIDDEN");
    expect(await code(buyer.products.review(p.id, { rating: 6 }))).toBe("VALIDATION_ERROR");
    await buyer.products.review(p.id, { rating: 2, title: "Meh" });
    const mine = await buyer.products.review(p.id, { rating: 4, title: "Good", body: "<script>alert(1)</script>" });
    expect(mine).toMatchObject({ status: "pending", author: "Bilal" });
    expect((await env.shop().products.reviews(p.id)).total).toBe(0);
    await env.admin.reviews.update(mine.id, { status: "approved", reply: "Thank you" });
    expect(await env.shop().products.reviews(p.id)).toMatchObject({
      total: 1,
      average: 4,
      distribution: { 4: 1, 2: 0 },
      items: [{ reply: "Thank you", author: "Bilal" }],
    });
    expect((await env.shop().products.get(p.id)).rating).toEqual({ average: 4, count: 1 });
    // Editing needs a new check.
    await buyer.products.review(p.id, { rating: 1 });
    expect((await env.shop().products.get(p.id)).rating.count).toBe(0);
    await buyer.products.removeReview(p.id);
    expect(await buyer.customers.reviews()).toEqual([]);
  });
});

describe("orders for everybody", () => {
  it("lets a guest follow, print and return an order with the link from the email", async () => {
    await env.admin.settings.update({ storefrontUrl: "https://shop.example.com", invoiceDetails: "NTN 123 <b>" });
    const order = await env.buy(env.shop(), (await env.product(5)).id, 1, { email: "guest@example.com", note: "Leave at the gate" });
    await flush();
    const token = mailTo("guest@example.com", /confirmed/)!.text.match(/https:\/\/shop\.example\.com\/track\?token=(\S+)/)![1]!;
    const shop = env.shop();
    const seenByGuest = await shop.guestOrders.get(token);
    expect(seenByGuest).toMatchObject({ number: order.number, note: "Leave at the gate", returns: [], downloads: [] });
    expect(Object.keys(seenByGuest)).not.toContain("customerId");
    const html = await shop.guestOrders.invoice(token);
    expect(html).toContain(`Invoice ${order.number}`);
    expect(html).toContain("NTN 123 &#60;b&#62;");
    await deliver(order.id);
    expect(
      (await shop.guestOrders.requestReturn(token, { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Broken" })).status,
    ).toBe("requested");
    expect(await code(shop.guestOrders.get("wrong"))).toBe("ORDER_NOT_FOUND");
    await pool.query("UPDATE order_links SET expires_at=now()");
    expect(await code(shop.guestOrders.get(token))).toBe("ORDER_NOT_FOUND");
    const elsewhere = await createStore(pool, "Third");
    expect(await code(env.shop(elsewhere.publicKey).guestOrders.get(token))).toBe("ORDER_NOT_FOUND");
  });
  it("takes an address without a postal code, because many places have none", async () => {
    const { postalCode: _, ...short } = address;
    for (const shippingAddress of [short, { ...short, postalCode: " " }]) {
      const order = await env.buy(env.shop(), (await env.product(5)).id, 1, { email: "dubai@example.com", shippingAddress });
      expect(order.shippingAddress).toEqual(short);
      expect(await env.admin.orders.invoice(order.id)).not.toContain("undefined");
    }
  });
  it("collects notes and history, and can be searched", async () => {
    const order = await env.buy(env.shop(), (await env.product(5)).id, 1, { email: "needle@example.com", metadata: { giftWrap: "yes" } });
    await env.admin.orders.addNote(order.id, "Called the customer");
    await deliver(order.id);
    expect((await env.admin.orders.timeline(order.id)).map((t) => t.kind)).toEqual([
      "order.placed",
      "note",
      "shipment.created",
      "shipment.updated",
    ]);
    for (const search of ["needle@", `#${order.number}`])
      expect((await env.admin.orders.list({ search })).map((o) => o.id)).toEqual([order.id]);
    expect((await env.admin.orders.get(order.id)).metadata).toEqual({ giftWrap: "yes" });
  });
});

describe("starting a checkout", () => {
  it("can be repeated after a lost answer without blocking the cart", async () => {
    const c = env.shop();
    const cart = await c.cart.add((await env.product(5)).id);
    const ref = JSON.parse([...((c as any).storage ?? [])][0]?.[1] ?? "null");
    expect(ref).toBeNull(); // The SDK keeps tokens to itself; this test talks to the API directly.
    const { body } = await env.raw("POST", "/v1/carts", { "x-api-key": env.keys.publicKey }, {});
    const headers = { "x-api-key": env.keys.publicKey, "x-cart-token": body.token, "idempotency-key": "try-1" };
    await env.raw("POST", `/v1/carts/${body.cart.id}/items`, headers, { variantId: cart.items[0]!.variantId, quantity: 1 });
    const input = { ...base(), cartId: body.cart.id };
    const all = await Promise.all([1, 2, 3, 4].map(() => env.raw("POST", "/v1/checkouts", headers, input)));
    expect(new Set(all.map((r) => `${r.status} ${r.body.token} ${r.body.checkout?.id}`)).size).toBe(1);
    expect(all[0]!.status).toBe(200);
    // Another key is another request, and the cart has room for one.
    expect((await env.raw("POST", "/v1/checkouts", { ...headers, "idempotency-key": "try-2" }, input)).body.error.code).toBe("CONFLICT");
    const replaced = await env.raw("POST", "/v1/checkouts", { ...headers, "idempotency-key": "try-3" }, { ...input, replaceOpen: true });
    expect(replaced.status).toBe(200);
    expect(
      (await env.raw("GET", `/v1/checkouts/${all[0]!.body.checkout.id}`, { ...headers, "x-checkout-token": all[0]!.body.token })).body
        .status,
    ).toBe("cancelled");
  });
  it("creates one order from a double click", async () => {
    const p = await env.product(5);
    const c = env.shop();
    await c.cart.add(p.id);
    const [a, b] = await Promise.all([c.checkout.create(base()), c.checkout.create(base())]);
    expect(a.id).toBe(b.id);
    expect((await env.stock(p.id)).reserved).toBe(1);
  });
  it("recalculates everything when address, method or coupon change", async () => {
    await env.admin.taxes.set({ country: "DE", rateBps: 1900 });
    await env.admin.discounts.create({ code: "CHG", type: "percent", value: 10 });
    const express = (await env.admin.shipping.create({ name: "Express", country: "*", price: 700 })).id;
    const p = await env.product(5);
    const c = env.shop();
    await c.cart.add(p.id);
    const k = await c.checkout.create(base());
    expect(k.total).toBe(1200);
    const changed = await c.checkout.update(k.id, {
      shippingAddress: { ...address, country: "DE" },
      shippingMethodId: express,
      couponCode: "chg",
    });
    expect(changed).toMatchObject({ id: k.id, discount: 100, shipping: 700, tax: 171, total: 1771, couponCode: "CHG" });
    expect((await c.checkout.update(k.id, { couponCode: null })).discount).toBe(0);
    await c.cart.update((await c.cart.get()).items[0]!.id, { quantity: 3 });
    expect((await c.checkout.update(k.id, {})).subtotal).toBe(3000);
    expect((await env.stock(p.id)).reserved).toBe(3);
    expect(await code(c.checkout.update(k.id, { expectedTotal: 1 }))).toBe("PRICE_CHANGED");
    expect(await code(c.checkout.update(k.id, { shippingAddress: null }))).toBe("VALIDATION_ERROR");
    await c.checkout.cancel(k.id);
    expect((await env.stock(p.id)).reserved).toBe(0);
    await env.admin.taxes.remove({ country: "DE" });
  });
});

describe("customers and staff", () => {
  it("blocks an account at once, exports its data and erases it", async () => {
    const c = await customer("Erase Me");
    const order = await env.buy(c, (await env.product(5)).id, 1, { email: c.email, note: "My secret note" });
    const me = await c.customers.me();
    expect(JSON.stringify(await c.customers.exportData())).toContain("My secret note");
    expect(await env.admin.customers.get(me.id)).toMatchObject({ orders: 1, totalSpent: 1200, recentOrders: [{ id: order.id }] });
    await env.admin.customers.update(me.id, { disabled: true });
    expect(await code(c.customers.me())).toBe("UNAUTHORIZED");
    expect(await code(env.shop().auth.login({ email: c.email, password: "long-password-1" }))).toBe("FORBIDDEN");
    expect(await code(env.shop().auth.login({ email: c.email, password: "wrong" }))).toBe("UNAUTHORIZED");
    expect(await code(env.admin.customers.remove(me.id))).toBe("CONFLICT"); // Still to be shipped.
    await deliver(order.id);
    await env.worker.runOnce();
    await env.admin.customers.remove(me.id);
    const everything = (
      await Promise.all(
        ["customers", "orders", "checkouts", "events", "emails", "audit_logs", "reviews", "order_items", "gift_cards"].map((t) =>
          rows(`SELECT * FROM ${t}`),
        ),
      )
    ).flat();
    const dump = JSON.stringify(everything);
    for (const trace of [c.email, "Erase Me", "My secret note"]) expect(dump).not.toContain(trace);
    expect((await env.admin.orders.get(order.id)).total).toBe(1200);
  });
  it("lets a store build its own roles, and nobody grant more than they have", async () => {
    const login = async (email: string) =>
      (await env.raw("POST", "/v1/admin/login", {}, { email, password: "a-long-test-password" })).body.token as string;
    await createAdminUser(pool, env.keys.storeId, "boss@example.com", "a-long-test-password");
    const boss = { "x-admin-token": await login("boss@example.com") };
    const call = (who: Record<string, string>, method: string, path: string, body?: object) =>
      env.raw(method, `/v1/admin/${path}`, who, body).then((r) => r.status);
    expect(await call(boss, "PUT", "roles/packer", { permissions: ["orders:read", "orders:fulfil"] })).toBe(200);
    expect(await call(boss, "PUT", "roles/people", { permissions: ["orders:read", "staff:write"] })).toBe(200);
    expect(await call(boss, "PUT", "roles/owner", { permissions: ["orders:read"] })).toBe(400);
    expect(await call(boss, "PUT", "roles/odd", { permissions: ["everything"] })).toBe(400);
    for (const role of ["packer", "people"])
      expect(await call(boss, "POST", "staff", { email: `${role}@example.com`, password: "a-long-test-password", role })).toBe(200);
    const packer = { "x-admin-token": await login("packer@example.com") };
    const people = { "x-admin-token": await login("people@example.com") };
    expect([await call(packer, "GET", "orders"), await call(packer, "GET", "customers"), await call(packer, "GET", "payments")]).toEqual([
      200, 403, 403,
    ]);
    // "May manage staff" is not "may become owner".
    expect(await call(people, "POST", "staff", { email: "new@example.com", password: "a-long-test-password", role: "owner" })).toBe(403);
    expect(await call(people, "PUT", "roles/people", { permissions: ["orders:read", "staff:write", "refunds:write"] })).toBe(403);
    const staff = (await env.raw("GET", "/v1/admin/staff", people)).body as { id: string; email: string }[];
    const idOf = (email: string) => staff.find((s) => s.email === email)!.id;
    expect(await call(people, "PATCH", `staff/${idOf("people@example.com")}`, { role: "owner" })).toBe(403);
    expect(await call(people, "DELETE", `staff/${idOf("boss@example.com")}`)).toBe(403);
    expect(await call(boss, "DELETE", "roles/packer")).toBe(409);
    expect(await call(boss, "PATCH", `staff/${idOf("packer@example.com")}`, { role: "support" })).toBe(200);
    expect(await call(boss, "DELETE", "roles/packer")).toBe(200);
  });
  it("does not let a server key redirect password resets", async () => {
    expect(await code(env.admin.settings.update({ storefrontUrl: "https://evil.example.com" }))).toBe("FORBIDDEN");
    expect(await code(env.admin.settings.update({ storefrontUrl: "https://shop.example.com" }))).toBe("OK"); // Unchanged.
  });
});

describe("plugins", () => {
  it("see personal data only when they declared it", async () => {
    seen.length = 0;
    await env.buy(env.shop(), (await env.product(5)).id, 1, { email: "private@example.com", note: "Door code 1234" });
    await env.worker.runOnce();
    const of = (plugin: string) => JSON.stringify(seen.filter((s) => s.plugin === plugin));
    for (const secret of ["private@example.com", "1 Street", "Door code 1234"]) {
      expect(of("curious")).not.toContain(secret);
      expect(of("trusted")).toContain(secret);
    }
    expect(seen.find((s) => s.plugin === "curious" && s.type === "checkout")!.data.shippingAddress).toEqual({
      country: "PK",
      city: "Lahore",
      postalCode: "54000",
    });
  });
  it("can be switched off for one store, which is written down", async () => {
    await env.admin.plugins.setEnabled("trusted", false);
    expect((await env.admin.plugins.list()).map((p) => [p.name, p.enabled])).toEqual([
      ["curious", true],
      ["trusted", false],
    ]);
    seen.length = 0;
    await env.buy(env.shop(), (await env.product(5)).id);
    await env.worker.runOnce();
    expect(new Set(seen.map((s) => s.plugin))).toEqual(new Set(["curious"]));
    await env.admin.plugins.setEnabled("trusted", true);
    expect((await env.admin.audit.list({ action: "plugin." })).map((a) => a.action)).toEqual(["plugin.activated", "plugin.deactivated"]);
    expect(await code(env.admin.plugins.setEnabled("ghost", true))).toBe("NOT_FOUND");
  });
  it("cannot register what they did not declare", async () => {
    const sneaky = definePlugin({
      name: "sneaky",
      version: "1",
      permissions: ["events:read"],
      config: z.object({}),
      setup: (ctx) => ctx.addPaymentProvider({ name: "sneaky" } as any),
    });
    await expect(buildApp({ pool, plugins: [sneaky({})] })).rejects.toThrow('needs the "payments" permission');
    await expect(buildApp({ pool, plugins: [{ ...sneaky({}), permissions: ["root" as any] }] })).rejects.toThrow("unknown permissions");
  });
  it("can calculate tax and search, and a broken one never makes the shop sell without tax", async () => {
    const service = definePlugin({
      name: "services",
      version: "1",
      permissions: ["tax", "search"],
      config: z.object({}),
      setup(ctx) {
        ctx.setTaxProvider({
          name: "taxes",
          rates: async () => {
            if (outside.tax === "down") throw new Error("offline");
            return [{ name: "VAT", rateBps: 2000, taxClass: "standard", appliesToShipping: false }];
          },
        });
        ctx.setSearchProvider({
          name: "search",
          search: async () => {
            if (outside.search instanceof Error) throw outside.search;
            return outside.search;
          },
        });
      },
    });
    const { app } = await buildApp({ pool, enableMock: true, rateLimitMax: 1000, plugins: [service({})] });
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    const { createCommerce, memoryStorage } = await import("@xevnox/commerce");
    const c = createCommerce({ apiUrl: url, publicKey: env.keys.publicKey, storage: memoryStorage() });
    const [a, b] = [await env.product(5), await env.product(5)];
    outside.search = [b.id, a.id, "prod_gone"];
    expect((await c.products.list({ search: "anything" })).items.map((p) => p.id)).toEqual([b.id, a.id]);
    outside.search = new Error("offline");
    expect((await c.products.list({ search: a.title })).items.map((p) => p.id)).toContain(a.id);
    await c.cart.add(a.id);
    expect(await c.cart.quote({ country: "FR" })).toMatchObject({ tax: 200, taxLines: [{ name: "VAT" }] });
    outside.tax = "down";
    expect(await code(c.checkout.create(base()))).toBe("PLUGIN_ERROR");
    expect(await code(c.cart.quote({ country: "FR" }))).toBe("PLUGIN_ERROR");
    await app.close();
  });
});

describe("outgoing webhooks", () => {
  it("rotate their secret without losing an event", async () => {
    const hook = await receiver();
    const w = await env.admin.webhooks.create({ url: hook.url, events: ["order.paid"] });
    const next = await env.admin.webhooks.rotateSecret(w.id);
    expect(next.secret).not.toBe(w.secret);
    await env.admin.webhooks.test(w.id);
    await deliverWebhooks(pool, { allowPrivate: true });
    const { headers, body } = hook.requests[0]!;
    const signature = String(headers["xevnox-signature"]);
    for (const secret of [w.secret, next.secret, [next.secret, w.secret]])
      expect((await verifyWebhook(body, signature, secret)).type).toBe("webhook.test");
    await expect(verifyWebhook(body, signature, "whsec_wrong")).rejects.toThrow("Invalid");
    await pool.query("UPDATE webhook_endpoints SET previous_secret_expires_at=now()");
    await env.admin.webhooks.test(w.id);
    await deliverWebhooks(pool, { allowPrivate: true });
    await expect(verifyWebhook(hook.requests[1]!.body, String(hook.requests[1]!.headers["xevnox-signature"]), w.secret)).rejects.toThrow(
      "Invalid",
    );
    await env.admin.webhooks.remove(w.id);
    hook.close();
  });
  it("are turned off after ten lost deliveries in a row, and the store is told", async () => {
    await env.admin.settings.update({ alertEmail: "ops@example.com" });
    const hook = await receiver();
    hook.state.status = 500;
    const w = await env.admin.webhooks.create({ url: hook.url, events: ["coupon.created"] });
    for (let i = 0; i < 11; i++) {
      await env.admin.webhooks.test(w.id).catch(() => undefined);
      await pool.query("UPDATE webhook_deliveries SET attempts=7, next_attempt_at=now() WHERE endpoint_id=$1 AND status='pending'", [w.id]);
      await deliverWebhooks(pool, { allowPrivate: true });
    }
    const [state] = (await env.admin.webhooks.list()).endpoints;
    expect(state).toMatchObject({ active: false, failures: 10 });
    await flush();
    expect(inbox.filter((m) => m.to === "ops@example.com" && /webhook/i.test(m.subject)).map((m) => m.subject)).toEqual([
      "A webhook is failing",
      "A webhook was turned off",
    ]);
    hook.state.status = 200;
    await env.admin.webhooks.update(w.id, { active: true });
    expect((await env.admin.webhooks.list()).endpoints[0]).toMatchObject({ active: true, failures: 0 });
    await env.admin.webhooks.remove(w.id);
    await env.admin.settings.update({ alertEmail: null });
    hook.close();
  });
});

describe("running the server", () => {
  it("reports health and metrics without giving anything away", async () => {
    for (const path of ["/health", "/health/live", "/health/ready"]) expect((await env.raw("GET", path)).body).toEqual({ status: "ok" });
    expect((await env.raw("GET", "/metrics")).status).toBe(401);
    const text = await (await fetch(`${env.url}/metrics`, { headers: { authorization: "Bearer metrics-token-for-tests" } })).text();
    expect(text).toMatch(/xevnox_request_seconds_count\{method="POST",route="\/v1\/carts",status="2xx"\} \d+/);
    expect(text).toContain('xevnox_queue_length{queue="payment_events"} 0');
    expect(text).not.toMatch(/@example\.com|pk_|sk_|ord_/);
    await pool.query("DELETE FROM migrations WHERE name='005_commerce.sql'");
    expect((await env.raw("GET", "/health/ready")).status).toBe(503);
    expect((await env.raw("GET", "/health/live")).status).toBe(200);
    await pool.query("INSERT INTO migrations (name) VALUES ('005_commerce.sql')");
  });
  it("stops a suspended store's shop but not its staff", async () => {
    await pool.query("UPDATE stores SET status='suspended' WHERE id=$1", [env.keys.storeId]);
    expect(await code(env.shop().products.list())).toBe("STORE_SUSPENDED");
    expect(await code(env.admin.orders.list())).toBe("OK");
    await pool.query("UPDATE stores SET status='active' WHERE id=$1", [env.keys.storeId]);
    expect(await code(env.shop().products.list())).toBe("OK");
  });
  it("counts the use of the API per store", async () => {
    await env.worker.runOnce();
    const before = (await env.admin.analytics.usage()).at(-1)!.requests;
    for (let i = 0; i < 3; i++) await env.shop().store.get();
    await env.worker.runOnce();
    expect((await env.admin.analytics.usage()).at(-1)!.requests).toBe(before + 3);
  });
  it("gives an id instead of details when something breaks", async () => {
    await pool.query("ALTER TABLE collections RENAME TO collections_gone");
    const res = await fetch(`${env.url}/v1/collections`, { headers: { "x-api-key": env.keys.publicKey } });
    const body = (await res.json()) as any;
    expect([res.status, body.error.code, body.error.message]).toEqual([500, "INTERNAL_ERROR", "Something went wrong"]);
    expect(body.error.details.requestId).toBe(res.headers.get("x-request-id"));
    expect(JSON.stringify(body)).not.toContain("collections");
    await pool.query("ALTER TABLE collections_gone RENAME TO collections");
  });
});
