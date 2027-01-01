import type { Report, ReportName } from "@xevnox/commerce/admin";
import { checkIntegrity, createAdminUser, csvCell, resendEmail } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { address, code, type Env, pool, setup } from "./helpers.js";

let env: Env;
const today = new Date().toISOString().slice(0, 10);
const range = { from: today, to: today };
/** A small trading day whose numbers can be worked out by hand. */
beforeAll(async () => {
  env = await setup({}, { currency: "usd" });
  await env.admin.taxes.set({ country: "PK", rateBps: 1000, name: "GST" });
  await env.admin.discounts.create({ code: "TEN", type: "percent", value: 10 });
  const [mug, hat] = [
    await env.product(10, 1000, { title: "Mug", category: "kitchen" }),
    await env.product(10, 3000, { title: '=HYPERLINK("http://evil")', category: "clothes" }),
  ];
  const gift = (await env.admin.giftCards.create({ amount: 500 }))[0]!;
  // 1: 2 mugs, 10% off: 2000 - 200 + 200 shipping + 180 tax = 2180, of which 500 by gift card.
  const a = await env.buy(env.shop(), mug.id, 2, { couponCode: "TEN", giftCards: [gift.code], email: "a@example.com" });
  // 2: 1 hat: 3000 + 200 + 300 = 3500. Fully refunded by cancelling.
  const b = await env.buy(env.shop(), hat.id, 1, { email: "b@example.com" });
  await env.admin.orders.update(b.id, { status: "cancelled" });
  // 3: 1 mug by the first customer: 1000 + 200 + 100 = 1300. 300 refunded, delivered.
  const c = await env.buy(env.shop(), mug.id, 1, { email: "a@example.com" });
  await env.admin.orders.refund(c.id, { amount: 300, reason: "Chipped" }, "r1");
  await env.admin.orders.ship(c.id, { carrier: "TCS" });
  await env.admin.orders.updateShipment(c.id, { status: "delivered" });
  const r = await env.admin.returns.create(c.id, { items: [{ orderItemId: c.items[0]!.id, quantity: 1 }], reason: "Changed my mind" });
  await env.admin.returns.decide(r.id, { decision: "approved" });
  // One checkout that led nowhere.
  const lost = env.shop();
  await lost.cart.add(mug.id);
  await lost.checkout.create({ email: "c@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
  expect(a.total).toBe(2180);
});
afterAll(async () => {
  expect(await checkIntegrity(pool)).toEqual([]);
  await env.teardown();
});
const get = (name: ReportName) => env.admin.reports.get(name, range);
const sum = (r: Report, key: string) => r.rows.reduce((n, row) => n + Number(row[key] ?? 0), 0);

describe("analytics", () => {
  it("adds up to what really happened", async () => {
    const a = await env.admin.analytics.get(range);
    expect(a.totals).toMatchObject({
      orders: 3,
      gross: 6980,
      refunded: 3800,
      net: 3180,
      averageOrderValue: 2327,
      discounts: 200,
      tax: 580,
      shipping: 600,
      cancelledOrders: 1,
    });
    expect(a.conversion).toEqual({ started: 4, reachedPayment: 3, completed: 3, percent: 75 });
    expect(a.buyers).toEqual({ total: 2, returning: 0, returningPercent: 0 });
    expect(a.paymentMethods).toEqual([
      { method: "mock", payments: 3, amount: 6480 },
      { method: "gift_card", payments: 1, amount: 500 },
    ]);
    expect(a.categories).toEqual([{ name: "kitchen", units: 3, revenue: 2800 }]);
    expect(a.shipments).toMatchObject({ shipped: 1, delivered: 1, returned: 0 });
    expect(a.returns).toEqual({ requested: 1, refunded: 0, amount: 0 });
  });
  it("shows nothing for days on which nothing happened", async () => {
    const a = await env.admin.analytics.get({ from: "2020-01-01", to: "2020-01-31" });
    expect(a.totals).toMatchObject({ orders: 0, gross: 0, net: 0, averageOrderValue: 0 });
    expect(a.conversion.percent).toBeNull();
    expect(a.series).toHaveLength(31);
  });
});

describe("reports", () => {
  it("agree with the analytics and with each other", async () => {
    const a = (await env.admin.analytics.get(range)).totals;
    const sales = await get("sales");
    expect([sum(sales, "orders"), sum(sales, "gross"), sum(sales, "refunded"), sum(sales, "net"), sum(sales, "tax")]).toEqual([
      a.orders,
      a.gross,
      a.refunded,
      a.net,
      a.tax,
    ]);
    const orders = await get("orders");
    expect([orders.rows.length, sum(orders, "total"), sum(orders, "refunded")]).toEqual([3, a.gross, a.refunded]);
    expect(orders.rows[0]).toMatchObject({ methods: "gift_card + mock", country: "PK", discount: 200 });
    expect(sum(await get("payments"), "amount")).toBe(a.gross);
    expect(sum(await get("refunds"), "amount")).toBe(a.refunded);
    expect((await get("products")).rows).toMatchObject([{ title: "Mug", units: 3, orders: 2, revenue: 2800, returned: 0 }]);
    expect((await get("customers")).rows).toMatchObject([
      { email: "a@example.com", orders: 2, spent: 3480, refunded: 300, net: 3180 },
      { email: "b@example.com", net: 0 },
    ]);
    expect((await get("promotions")).rows).toMatchObject([{ promotion: "TEN", kind: "code", orders: 1, discount: 200, revenue: 2180 }]);
    expect((await get("taxes")).rows).toEqual([{ country: "PK", region: "", name: "GST", rate: 10, orders: 2, taxable: 2800, tax: 280 }]);
    expect((await get("returns")).rows).toMatchObject([{ status: "approved", items: "1 x Mug" }]);
    expect((await get("shipments")).rows).toMatchObject([{ carrier: "TCS", status: "delivered", charged: 200 }]);
    expect((await get("gift-cards")).rows).toMatchObject([{ initial: 500, spent: 500, balance: 0 }]);
    const stock = (await get("inventory")).rows.find((r) => r.title === "Mug")!;
    expect(stock).toMatchObject({ onHand: 7, reserved: 1, available: 6, sold30: 3, daysLeft: 60, value: 7000 });
    for (const { name } of await env.admin.reports.list()) expect((await get(name)).columns.length).toBeGreaterThan(2);
  });
  it("come as CSV that a spreadsheet can add up and that runs no formulas", async () => {
    const csv = await env.admin.reports.csv("sales", range);
    expect(csv.startsWith("Date,Orders,Goods (USD),")).toBe(true);
    expect(csv).toContain(`${today},3,60.00,2.00,6.00,5.80,69.80,38.00,0.00,31.80\r\n`);
    expect(await env.admin.reports.csv("inventory")).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(["=1+1", "+1", "-1", "@x", "a,b", 'say "hi"', "plain", -5, null].map(csvCell)).toEqual([
      "'=1+1",
      "'+1",
      "'-1",
      "'@x",
      '"a,b"',
      '"say ""hi"""',
      "plain",
      "-5",
      "",
    ]);
    const res = await fetch(`${env.url}/v1/admin/reports/orders?format=csv&from=${today}&to=${today}`, {
      headers: { "x-api-key": env.keys.secretKey },
    });
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="orders-${today}-${today}.csv"`);
    // The mark that makes Excel read Urdu names correctly is in the file itself (text() would hide it).
    expect([...new Uint8Array(await res.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });
  it("need the right permission and a sensible range", async () => {
    await createAdminUser(pool, env.keys.storeId, "support@example.com", "a-long-test-password", "support");
    const { token } = (await env.raw("POST", "/v1/admin/login", {}, { email: "support@example.com", password: "a-long-test-password" }))
      .body;
    expect((await env.raw("GET", "/v1/admin/reports/sales", { "x-admin-token": token })).status).toBe(403);
    expect(await code(env.admin.reports.get("sales", { from: "2020-01-01", to: "2026-01-01" }))).toBe("VALIDATION_ERROR");
    expect(await code(env.admin.reports.get("nothing" as ReportName))).toBe("NOT_FOUND");
  });
  it("show the sales of one product or category by day", async () => {
    const other = await env.product(5, 700, { title: "Towel", category: "bath" });
    await env.buy(env.shop(), other.id, 2);
    const mug = (await env.admin.products.list({ search: "Mug" })).items[0]!;
    const only = (filter: { product?: string; category?: string }) => env.admin.reports.get("product-sales", { ...range, ...filter });
    for (const filter of [{ product: mug.id }, { product: mug.slug }, { category: "kitchen" }, { product: mug.slug, category: "kitchen" }])
      expect((await only(filter)).rows).toEqual([{ date: today, units: 3, orders: 2, revenue: 2800 }]);
    expect((await only({ category: "bath" })).rows).toMatchObject([{ units: 2, orders: 1, revenue: 1400 }]);
    expect((await only({ product: mug.slug, category: "bath" })).rows).toMatchObject([{ units: 0, orders: 0, revenue: 0 }]);
    expect((await only({})).rows).toMatchObject([{ units: 5, orders: 3, revenue: 4200 }]);
    expect((await env.admin.reports.get("products", { ...range, category: "bath" })).rows).toMatchObject([{ title: "Towel", units: 2 }]);
    // A filter that a report does not know is refused instead of ignored.
    expect(await code(env.admin.reports.get("sales", { ...range, category: "bath" }))).toBe("VALIDATION_ERROR");
  });
});

describe("Resend", () => {
  it("sends what Resend documents, with a key that makes repeats harmless, and explains refusals", async () => {
    const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
    let answer = () => new Response('{"id":"1"}');
    const provider = resendEmail({
      apiKey: "re_test",
      from: "Shop <shop@example.com>",
      fetch: async (url, init) => {
        calls.push({ url: String(url), headers: init!.headers as Record<string, string>, body: JSON.parse(String(init!.body)) });
        return answer();
      },
    });
    const message = { to: "a@example.com", subject: "Hi", text: "T", html: "<p>T</p>" };
    await provider.send(message, "xevnox-email-1");
    expect(calls[0]).toEqual({
      url: "https://api.resend.com/emails",
      headers: { authorization: "Bearer re_test", "content-type": "application/json", "idempotency-key": "xevnox-email-1" },
      body: { from: "Shop <shop@example.com>", to: ["a@example.com"], subject: "Hi", text: "T", html: "<p>T</p>" },
    });
    answer = () =>
      new Response('{"statusCode":403,"message":"The example.com domain is not verified","name":"validation_error"}', { status: 403 });
    await expect(provider.send(message, "k")).rejects.toThrow("Resend responded 403: The example.com domain is not verified");
  });
});
