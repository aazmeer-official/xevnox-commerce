import { readFile } from "node:fs/promises";
import { createCommerce, memoryStorage } from "@xevnox/commerce";
import { createAdmin } from "@xevnox/commerce/admin";
import { buildApp, checkIntegrity, createApiKey, migrate, pendingMigrations } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import ids from "./fixtures/phase3.json" with { type: "json" };
import { pool } from "./helpers.js";

/** The fixture was written by the code of the previous version (commit fe4c820), not by hand. It contains work that was interrupted on purpose. */
const AFTER_PHASE_3 = [
  "004_payment_ledger.sql",
  "005_commerce.sql",
  "006_speed.sql",
  "007_late_payments.sql",
  "008_audit.sql",
  "009_staff_mfa.sql",
  "010_backup_runs.sql",
  "011_categories_keys.sql",
  "012_platform.sql",
  "013_staff_reset_emails.sql",
  "014_cash_on_delivery.sql",
];
const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
async function oldDatabase() {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await migrate(pool, { upTo: "003_phase3.sql" });
  await pool.query(await readFile(new URL("./fixtures/phase3.sql", import.meta.url), "utf8"));
}
const snapshot = async (paymentOf: string) => ({
  orders:
    await rows(`SELECT o.id, o.number, o.total, o.discount, o.tax, o.shipping, o.status, o.payment_status, o.fulfillment_status, o.email, o.shipping_address,
    (SELECT sum(amount)::bigint FROM payments p WHERE ${paymentOf}) AS paid FROM orders o ORDER BY o.id`),
  stock: await rows("SELECT id, on_hand, reserved, price FROM variants ORDER BY id"),
  refunds: await rows("SELECT id, payment_id, amount, status, idempotency_key, provider_ref FROM refunds ORDER BY id"),
  customers: await rows("SELECT id, email, name, password_hash FROM customers ORDER BY id"),
  staff: await rows("SELECT id, email, role FROM admin_users ORDER BY id"),
  counts: await rows(
    "SELECT (SELECT count(*)::int FROM events) AS events, (SELECT count(*)::int FROM emails) AS emails, (SELECT count(*)::int FROM audit_logs) AS audit, (SELECT count(*)::int FROM checkouts) AS checkouts, (SELECT count(*)::int FROM carts) AS carts",
  ),
});

let before: Awaited<ReturnType<typeof snapshot>>;
let server: Awaited<ReturnType<typeof buildApp>>;
let admin: ReturnType<typeof createAdmin>;
let url: string;
let publicKey: string;
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await oldDatabase();
  before = await snapshot("p.id=o.payment_id");
});
afterAll(async () => {
  await server?.app.close();
  await pool.end();
});

describe("upgrading a database with real data", () => {
  it("applies all migrations once and keeps every amount, unit and account", async () => {
    expect(await pendingMigrations(pool)).toEqual(AFTER_PHASE_3);
    // Two servers that start at the same moment do not get in each other's way.
    const applied = await Promise.all([migrate(pool), migrate(pool)]);
    expect(applied.flat().sort()).toEqual(AFTER_PHASE_3);
    expect(await migrate(pool)).toEqual([]);
    expect(await snapshot("p.order_id=o.id")).toEqual(before);
    expect(before.orders.length).toBeGreaterThanOrEqual(8);
    expect(await checkIntegrity(pool)).toEqual([]);
  });
  it("gives every old order line its exact share of discount and tax", async () => {
    const wrong = await rows(
      `SELECT o.id FROM orders o JOIN (SELECT order_id, sum(discount) AS d, sum(tax) AS t FROM order_items GROUP BY 1) i ON i.order_id=o.id WHERE i.d<>o.discount OR i.t<>o.tax`,
    );
    expect(wrong).toEqual([]);
    expect(Number((await rows("SELECT count(*) AS n FROM order_items WHERE discount > 0 AND tax > 0"))[0].n)).toBeGreaterThan(0);
  });
  it("continues with the old data: refunds, cancellations, shipping methods and sign-in", async () => {
    server = await buildApp({ pool, enableMock: true, rateLimitMax: 10_000, strictRateLimitMax: 10_000 });
    url = await server.app.listen({ port: 0, host: "127.0.0.1" });
    admin = createAdmin({ apiUrl: url, secretKey: (await createApiKey(pool, ids.storeId, "secret")).key });
    publicKey = (await createApiKey(pool, ids.storeId, "public")).key;
    const c = createCommerce({ apiUrl: url, publicKey, storage: memoryStorage() });
    await c.auth.login({ email: "member@old.example.com", password: "long-password-1" });
    expect((await c.orders.getMyOrders()).map((o) => o.id)).toEqual([ids.orders.member]);
    expect((await c.customers.addresses.list()).length).toBe(1);

    expect((await admin.orders.refund(ids.orders.partly, { amount: 500 }, "after-upgrade")).status).toBe("succeeded");
    expect(await admin.orders.get(ids.orders.partly)).toMatchObject({ refunded: 1500, paymentStatus: "partially_refunded" });
    const coupon = await admin.orders.get(ids.orders.coupon);
    expect(coupon.discounts).toEqual([{ label: "OLD10", amount: coupon.discount }]);
    expect((await admin.orders.update(ids.orders.coupon, { status: "cancelled" })).status).toBe("cancelled");
    expect((await admin.settings.get()).shippingZones.map((z) => z.name).sort()).toEqual(["Everywhere", "PK"]);
    await c.cart.add((await c.products.get("shoes")).id);
    expect((await c.cart.shippingOptions({ country: "PK" })).map((o) => o.name)).toEqual(["City", "Standard"]);
    expect(await c.cart.quote({ country: "PK" })).toMatchObject({ discountLabel: "Shoes week", tax: Math.round((5333 - 373) * 0.16) });
  });
  it("finishes a cancellation that the old server had started", async () => {
    await pool.query("UPDATE refunds SET next_check_at=now()");
    await server.payments.work();
    expect(await admin.orders.get(ids.orders.stuck)).toMatchObject({ status: "cancelled", paymentStatus: "refunded" });
  });
  it("lets customers finish a checkout they had started before the upgrade", async () => {
    // The browser still holds its token; the test sets a known one.
    const token = async (id: string) => {
      await pool.query("UPDATE checkouts SET token_hash=encode(sha256('old-token'),'hex') WHERE id=$1", [id]);
      return { "x-api-key": publicKey, "x-checkout-token": "old-token", "content-type": "application/json" };
    };
    const call = async (path: string, headers: Record<string, string>, body: object = {}) =>
      (await fetch(`${url}/v1/checkouts/${path}`, { method: "POST", headers, body: JSON.stringify(body) })).json() as Promise<any>;
    for (const id of [ids.waiting, ids.notStarted]) {
      const headers = await token(id);
      expect((await call(`${id}/payment`, headers, { provider: "mock" })).status).toBe("pending");
      await call(`${id}/mock-pay`, headers);
      expect((await call(`${id}/sync`, headers)).status).toBe("completed");
    }
    const [order] = await rows("SELECT id FROM orders WHERE checkout_id=$1", [ids.waiting]);
    const o = await admin.orders.get(order.id);
    expect(o.items.reduce((n, i) => n + i.discount, 0)).toBe(o.discount);
    // The coupon had three uses: one old order (cancelled orders count), the waiting checkout, and one more.
    expect((await admin.discounts.list()).find((d) => d.code === "OLD10")!.used).toBe(2);
    expect(await checkIntegrity(pool)).toEqual([]);
  });
});

describe("a migration that cannot be applied", () => {
  it("changes nothing at all", async () => {
    await oldDatabase();
    // An order whose payment belongs to another checkout. That must be looked at by a person and not be guessed.
    await pool.query("UPDATE orders SET payment_id=(SELECT payment_id FROM orders WHERE id=$2) WHERE id=$1", [
      ids.orders.plain,
      ids.orders.member,
    ]);
    await expect(migrate(pool)).rejects.toThrow("An order has a payment from another checkout");
    expect(await pendingMigrations(pool)).toEqual(AFTER_PHASE_3);
    expect(await rows("SELECT 1 FROM information_schema.columns WHERE table_name='payments' AND column_name='order_id'")).toEqual([]);
    expect(await rows("SELECT 1 FROM information_schema.columns WHERE table_name='orders' AND column_name='payment_id'")).toHaveLength(1);
  });
  it("is noticed when its file was edited after it had been applied", async () => {
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
    await migrate(pool);
    await pool.query("UPDATE migrations SET checksum='something else' WHERE name='002_email_and_admin.sql'");
    await expect(migrate(pool)).rejects.toThrow("002_email_and_admin.sql was changed after it had been applied");
  });
});
