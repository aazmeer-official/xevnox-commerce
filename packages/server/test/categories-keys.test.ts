import { createAdmin } from "@xevnox/commerce/admin";
import { createApiKey, createPool, migrate } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { address, code, type Env, pool, setup } from "./helpers.js";

let env: Env;
beforeAll(async () => {
  env = await setup();
});
afterAll(() => env.teardown());
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;

describe("categories", () => {
  it("form a tree, and a category shows what is below it", async () => {
    const { categories } = env.admin;
    const clothing = await categories.create({ name: "Clothing", description: "To wear", position: 1 });
    const shirts = await categories.create({ name: "Shirts", parentId: clothing.id });
    await categories.create({ name: "Empty" });
    const shirt = await env.product(5, 1000, { category: "Shirts" });
    const coat = await env.product(5, 1000, { category: "Clothing" });
    await env.product(5, 1000, { category: "Lamps" }); // Nobody created this one before, which has always been allowed.
    await env.product(5, 1000, { category: "Shirts", status: "draft" });
    expect((await env.shop().categories.list()).map((c) => [c.name, c.parentId, c.products, c.totalProducts])).toEqual([
      ["Lamps", null, 1, 1],
      ["Shirts", clothing.id, 1, 1],
      ["Clothing", null, 1, 2],
    ]);
    const found = async (category: string) => (await env.shop().products.list({ category, sort: "title" })).items.map((p) => p.id);
    expect(await found("Clothing")).toEqual([shirt.id, coat.id]);
    expect(await found("Shirts")).toEqual([shirt.id]);
    expect(await found("Nothing")).toEqual([]);

    // No circles, nobody's own child, not endlessly deep.
    expect(await code(categories.update(clothing.id, { parentId: shirts.id }))).toBe("VALIDATION_ERROR");
    expect(await code(categories.update(clothing.id, { parentId: clothing.id }))).toBe("VALIDATION_ERROR");
    expect(await code(categories.create({ name: "Lost", parentId: "cat_nothing" }))).toBe("NOT_FOUND");
    let parentId = shirts.id;
    for (const name of ["three", "four", "five"]) parentId = (await categories.create({ name, parentId })).id;
    expect(await code(categories.create({ name: "six", parentId }))).toBe("VALIDATION_ERROR");
    expect(await code(categories.create({ name: "Shirts" }))).toBe("CONFLICT");
  });
  it("cannot be turned into a circle by two people at the same moment", async () => {
    const { categories } = env.admin;
    for (let i = 0; i < 5; i++) {
      const [a, b] = [await categories.create({ name: `a${i}` }), await categories.create({ name: `b${i}` })];
      const results = await Promise.all([
        code(categories.update(a.id, { parentId: b.id })),
        code(categories.update(b.id, { parentId: a.id })),
      ]);
      expect(results.sort()).toEqual(["OK", "VALIDATION_ERROR"]);
    }
  });
  it("take their products and discounts along when they get another name, and are deleted only when empty", async () => {
    const { categories, discounts } = env.admin;
    const list = await categories.list();
    const clothing = list.find((c) => c.name === "Clothing")!;
    await discounts.create({ code: "WEAR", type: "percent", value: 50, category: "Clothing" });
    await categories.update(clothing.id, { name: "Garments" });
    expect(await q("SELECT category FROM coupons WHERE code='WEAR'")).toEqual([{ category: "Garments" }]);
    const page = await env.shop().products.list({ category: "Garments", search: "garments" });
    expect(page.items.map((p) => p.category)).toEqual(["Garments"]); // Also found by the search under the new name.
    expect(await code(categories.remove(clothing.id))).toBe("CONFLICT");
    expect(await code(categories.remove(list.find((c) => c.name === "Empty")!.id))).toBe("OK");

    // The discount for the category above also counts for a shirt, and not for a lamp.
    const items = (await env.shop().products.list({})).items;
    const c = env.shop();
    await c.cart.add(items.find((p) => p.category === "Shirts")!.id);
    expect((await c.cart.quote({ couponCode: "WEAR" })).discount).toBe(500);
    const d = env.shop();
    await d.cart.add(items.find((p) => p.category === "Lamps")!.id);
    expect(await code(d.cart.quote({ couponCode: "WEAR" }))).toBe("INVALID_COUPON");
    const order = await env.buy(c, items.find((p) => p.category === "Garments")!.id, 1, { couponCode: "WEAR", shippingAddress: address });
    expect(order.discount).toBe(1000);
    const report = await env.admin.reports.get("products", { category: "Garments" });
    expect(report.rows).toHaveLength(2);
  });
  it("are made from the names in an existing database, and nothing is lost", async () => {
    const url = (process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test").replace(/[^/]+$/, "xevnox_upgrade_test");
    await pool.query("DROP DATABASE IF EXISTS xevnox_upgrade_test");
    await pool.query("CREATE DATABASE xevnox_upgrade_test");
    const old = createPool(url);
    await migrate(old, { upTo: "010_backup_runs.sql" });
    await old.query(`INSERT INTO stores (id,name,currency) VALUES ('s1','One','usd'), ('s2','Two','usd');
      INSERT INTO products (id,store_id,title,slug,category) VALUES ('p1','s1','A','a','Home & Garden'), ('p2','s1','B','b','Home & Garden'), ('p3','s2','C','c','Home & Garden'), ('p4','s2','D','d',NULL);
      INSERT INTO coupons (id,store_id,code,type,value,category) VALUES ('c1','s1','X','percent',5,'Only here');
      INSERT INTO api_keys (id,key_hash,store_id,kind) VALUES ('k','h','s1','secret')`);
    await migrate(old);
    expect((await old.query("SELECT store_id, name FROM categories ORDER BY 1,2")).rows).toEqual([
      { store_id: "s1", name: "Home & Garden" },
      { store_id: "s1", name: "Only here" },
      { store_id: "s2", name: "Home & Garden" },
    ]);
    expect((await old.query("SELECT permissions, expires_at FROM api_keys")).rows).toEqual([{ permissions: null, expires_at: null }]);
    await old.end();
    await pool.query("DROP DATABASE xevnox_upgrade_test");
  });
});

describe("API keys", () => {
  const withKey = async (...rest: Parameters<typeof createApiKey> extends [any, any, any, ...infer R] ? R : never) => {
    const key = await createApiKey(pool, env.keys.storeId, "secret", ...rest);
    return { id: key.id, admin: createAdmin({ apiUrl: env.url, secretKey: key.key }), key: key.key };
  };
  it("with few rights can do only that", async () => {
    const { admin } = await withKey("Courier", { permissions: ["orders:read", "orders:fulfil"] });
    expect(await code(admin.orders.list())).toBe("OK");
    expect(await code(admin.customers.list())).toBe("FORBIDDEN");
    expect(await code(admin.products.list())).toBe("FORBIDDEN");
  });
  it("never get the right to manage staff or keys, even if the database says so", async () => {
    const { key } = await withKey("Forged", { permissions: ["staff:write", "keys:write", "orders:read"] });
    for (const path of ["/v1/admin/staff", "/v1/admin/api-keys"])
      expect((await env.raw("GET", path, { "x-api-key": key })).status).toBe(403);
  });
  it("end at their time, in the shop and for the admin", async () => {
    const { id, admin, key } = await withKey("Short", { expiresAt: new Date(Date.now() + 60_000) });
    expect(await code(admin.orders.list())).toBe("OK");
    expect((await env.raw("GET", "/v1/store", { "x-api-key": key })).status).toBe(200);
    await pool.query("UPDATE api_keys SET expires_at=now() WHERE id=$1", [id]);
    expect(await code(admin.orders.list())).toBe("UNAUTHORIZED");
    expect((await env.raw("GET", "/v1/store", { "x-api-key": key })).status).toBe(401);
  });
  it("show when they were last used", async () => {
    const { id, admin } = await withKey("Used", {});
    await admin.orders.list();
    await env.worker.runOnce();
    const [row] = await q("SELECT last_used_at FROM api_keys WHERE id=$1", [id]);
    expect(Date.now() - row.last_used_at.getTime()).toBeLessThan(60_000);
  });
});
