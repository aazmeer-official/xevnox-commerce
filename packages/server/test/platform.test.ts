import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAdmin } from "@xevnox/commerce/admin";
import { createPlatform } from "@xevnox/commerce/platform";
import { buildApp, createStore, diskStorage, runBilling } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { code, type Env, pool, setup } from "./helpers.js";

const TOKEN = "a-platform-token-with-more-than-32-characters";
let env: Env;
let platform: ReturnType<typeof createPlatform>;
beforeAll(async () => {
  env = await setup({
    platformToken: TOKEN,
    storage: diskStorage({ dir: mkdtempSync(join(tmpdir(), "xev-platform-")), publicUrl: "http://localhost" }),
  });
  platform = createPlatform({ apiUrl: env.url, token: TOKEN });
  await platform.plans.create({
    id: "free",
    name: "Free",
    price: 0,
    currency: "usd",
    limits: { stores: 1, products: 2, staff: 1, uploadBytes: 50 },
  });
  await platform.plans.create({ id: "pro", name: "Pro", price: 2900, currency: "usd", limits: { stores: 3 } });
  await platform.plans.create({ id: "trial", name: "Trial", price: 900, currency: "usd", trialDays: 14 });
});
afterAll(() => env.teardown());
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
let n = 0;
const account = (planId: string) => platform.accounts.create({ name: `Account ${++n}`, email: `a${n}@example.com`, planId });
const store = async (accountId: string, owner = true) => {
  const keys = await platform.stores.create({
    accountId,
    name: `Store ${++n}`,
    ...(owner && { owner: { email: `o${n}@example.com`, password: "a-long-password" } }),
  });
  return { ...keys, admin: createAdmin({ apiUrl: env.url, secretKey: keys.secretKey }), email: `o${n}@example.com` };
};
/** Moves everything of an account into the past, as if the days had gone by. */
const pass = async (accountId: string, days: number) => {
  const by = `make_interval(days => ${days})`;
  await pool.query(
    `UPDATE platform_subscriptions SET anchor=anchor-${by}, period_start=period_start-${by}, period_end=period_end-${by} WHERE account_id=$1`,
    [accountId],
  );
  await pool.query(
    `UPDATE platform_invoices SET period_start=period_start-${by}, period_end=period_end-${by}, due_at=due_at-${by} WHERE account_id=$1`,
    [accountId],
  );
  await Promise.all([runBilling(pool), runBilling(pool)]); // As on two servers at the same moment.
};
const product = (slug: string) => ({ title: slug, slug, variants: [{ sku: slug, title: "Default", price: 100 }] });

describe("access", () => {
  it("does not exist without a token, and accepts no other", async () => {
    await expect(buildApp({ pool, platformToken: "short" })).rejects.toThrow("32 characters");
    const plain = await buildApp({ pool });
    expect((await plain.app.inject({ url: "/v1/platform/overview", headers: { authorization: `Bearer ${TOKEN}` } })).statusCode).toBe(404);
    await plain.app.close();
    const routes = [
      ["GET", "/overview"],
      ["GET", "/plans"],
      ["POST", "/plans"],
      ["PATCH", "/plans/free"],
      ["GET", "/accounts"],
      ["POST", "/accounts"],
      ["GET", "/accounts/x"],
      ["PUT", "/accounts/x/plan"],
      ["POST", "/accounts/x/cancel"],
      ["POST", "/accounts/x/resume"],
      ["GET", "/stores"],
      ["POST", "/stores"],
      ["PATCH", "/stores/x"],
      ["GET", "/invoices"],
      ["POST", "/invoices/x/settle"],
      ["GET", "/log"],
    ];
    // The server's own list, so that a new route cannot be forgotten here.
    expect(routes.length).toBe(
      (await import("node:fs")).readFileSync(new URL("../src/platform-routes.ts", import.meta.url), "utf8").match(/"\/v1\/platform\//g)!
        .length,
    );
    for (const [method, path] of routes)
      for (const headers of [{}, { "x-api-key": env.keys.secretKey }, { authorization: `Bearer ${env.keys.secretKey}` }] as Record<
        string,
        string
      >[])
        expect([path, (await env.raw(method!, `/v1/platform${path}`, headers, method === "GET" ? undefined : {})).status]).toEqual([
          path,
          401,
        ]);
  });
});

describe("a new store", () => {
  it("is ready at once, and sees nothing of the others", async () => {
    const [a, b] = [await account("pro"), await account("pro")];
    const [one, two] = [await store(a.id), await store(b.id)];
    await one.admin.products.create({ ...product("mine"), status: "active" });
    expect((await env.shop(one.publicKey).products.list()).total).toBe(1);
    expect((await env.shop(two.publicKey).products.list()).total).toBe(0);
    const login = await env.raw("POST", "/v1/admin/login", {}, { email: one.email, password: "a-long-password" });
    const session = { "x-admin-token": login.body.token };
    expect((await env.raw("GET", "/v1/admin/me", session)).body).toMatchObject({ role: "owner", email: one.email });
    expect((await platform.accounts.get(a.id)).stores.map((s) => s.id)).toEqual([one.storeId]);
    expect((await platform.accounts.get(a.id)).usage).toMatchObject({ stores: 1, products: 1, staff: 1 });
  });
  it("is created completely or not at all", async () => {
    const a = await account("pro");
    const { email } = await store(a.id);
    const before = (await q("SELECT count(*)::int AS n FROM stores"))[0].n;
    const again = platform.stores.create({ accountId: a.id, name: "Same owner", owner: { email, password: "a-long-password" } });
    expect(await code(again)).toBe("CONFLICT");
    expect(await code(platform.stores.create({ accountId: "acc_nobody", name: "Lost" }))).toBe("NOT_FOUND");
    expect((await q("SELECT count(*)::int AS n FROM stores"))[0].n).toBe(before);
  });
});

describe("limits of a plan", () => {
  it("hold for stores, staff, products and uploads, also for many requests at once", async () => {
    const a = await account("free");
    const s = await store(a.id);
    expect(await code(store(a.id))).toBe("PLAN_LIMIT");
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => code(s.admin.products.create(product(`limit-${i}`)))));
    expect(results.filter((r) => r === "OK")).toHaveLength(2);
    expect(results.filter((r) => r === "PLAN_LIMIT")).toHaveLength(4);
    // Archiving makes room, and bringing it back needs room again.
    const [first] = (await s.admin.products.list()).items;
    await s.admin.products.update(first!.id, { status: "archived" });
    await s.admin.products.create(product("next"));
    expect(await code(s.admin.products.update(first!.id, { status: "active" }))).toBe("PLAN_LIMIT");

    const login = (await env.raw("POST", "/v1/admin/login", {}, { email: s.email, password: "a-long-password" })).body.token;
    const colleague = { email: `c${++n}@example.com`, password: "a-long-password", role: "support" };
    expect((await env.raw("POST", "/v1/admin/staff", { "x-admin-token": login }, colleague)).body.error.code).toBe("PLAN_LIMIT");

    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(22).fill(0)])]); // 30 bytes
    expect(await code(s.admin.media.upload(png))).toBe("OK");
    expect(await code(s.admin.media.upload(png))).toBe("PLAN_LIMIT");
    expect((await platform.accounts.get(a.id)).usage.uploadBytes).toBe(30);
  });
  it("do not touch stores that belong to no account", async () => {
    const own = await createStore(pool, "Self-hosted");
    const admin = createAdmin({ apiUrl: env.url, secretKey: own.secretKey });
    for (let i = 0; i < 5; i++) await admin.products.create(product(`free-${i}`));
  });
  it("count at once after a change of plan, which is refused when the account holds too much", async () => {
    const a = await account("pro");
    await store(a.id);
    await store(a.id);
    expect(await code(platform.accounts.changePlan(a.id, "free"))).toBe("PLAN_LIMIT");
    expect((await platform.accounts.get(a.id)).subscription!.planId).toBe("pro");
    const b = await account("free");
    await store(b.id);
    expect((await platform.accounts.changePlan(b.id, "pro")).subscription!.planId).toBe("pro");
    expect(await code(store(b.id))).toBe("OK");
  });
  it("only report too many requests", async () => {
    await platform.plans.create({ id: "few", name: "Few", price: 0, currency: "usd", limits: { requests: 2 } });
    const a = await account("few");
    const s = await store(a.id, false);
    for (let i = 0; i < 4; i++) await env.shop(s.publicKey).store.get();
    await env.worker.runOnce();
    expect(await platform.accounts.get(a.id)).toMatchObject({ usage: { requests: 4 }, over: ["requests"] });
    expect(await code(env.shop(s.publicKey).store.get())).toBe("OK");
  });
});

describe("months", () => {
  const invoices = (accountId: string) =>
    q("SELECT status, amount, number FROM platform_invoices WHERE account_id=$1 ORDER BY number", [accountId]);
  it("bring one invoice each, whoever asks how often", async () => {
    const a = await account("pro");
    expect(a.invoices).toMatchObject([{ amount: 2900, status: "open", overdue: false }]);
    await pass(a.id, 0);
    expect(await invoices(a.id)).toHaveLength(1);
    await pass(a.id, 95); // A server that was off for three months catches up.
    expect(await invoices(a.id)).toHaveLength(4);
    const free = await account("free");
    await pass(free.id, 95);
    expect(await invoices(free.id)).toHaveLength(0);
  });
  it("end on the right day after a short month", async () => {
    const a = await account("pro");
    await pool.query(
      "UPDATE platform_subscriptions SET anchor='2026-01-31T12:00Z', months=1, period_start='2026-01-31T12:00Z', period_end='2026-02-28T12:00Z' WHERE account_id=$1",
      [a.id],
    );
    await runBilling(pool);
    const ends = await q(
      "SELECT to_char(period_end AT TIME ZONE 'UTC','MM-DD') AS d FROM platform_invoices WHERE account_id=$1 AND period_start >= '2026-02-01' AND period_start < '2026-06-01' ORDER BY period_start",
      [a.id],
    );
    expect(ends.map((r) => r.d)).toEqual(["03-31", "04-30", "05-31", "06-30"]);
  });
  it("begin free of charge when the plan has a trial", async () => {
    const a = await account("trial");
    expect(a).toMatchObject({ subscription: { status: "trialing" }, invoices: [] });
    await pass(a.id, 13);
    expect(await invoices(a.id)).toHaveLength(0);
    await pass(a.id, 1);
    expect(await platform.accounts.get(a.id)).toMatchObject({ subscription: { status: "active" }, invoices: [{ amount: 900 }] });
  });
  it("without payment stop the stores after a while, and paying brings them back", async () => {
    const a = await account("pro");
    const s = await store(a.id);
    const byHand = await store(a.id);
    await platform.stores.setStatus(byHand.storeId, "suspended");
    await pass(a.id, 8);
    expect((await platform.accounts.get(a.id)).subscription!.status).toBe("past_due");
    expect(await code(env.shop(s.publicKey).store.get())).toBe("OK"); // There are two weeks to react.
    await pass(a.id, 14);
    expect(await code(env.shop(s.publicKey).store.get())).toBe("STORE_SUSPENDED");
    const [open] = (await platform.accounts.get(a.id)).invoices;
    await platform.invoices.settle(open!.id, { status: "paid", reference: "TX-1" });
    expect(await code(env.shop(s.publicKey).store.get())).toBe("OK");
    expect(await code(env.shop(byHand.publicKey).store.get())).toBe("STORE_SUSPENDED"); // Not suspended for the money.
    expect((await platform.accounts.get(a.id)).subscription!.status).toBe("active");
    expect(await code(platform.invoices.settle(open!.id, { status: "paid", reference: "TX-1" }))).toBe("OK"); // The same report again.
    expect(await code(platform.invoices.settle(open!.id, { status: "void", reference: "Mistake" }))).toBe("CONFLICT");
  });
  it("go on until the paid one is over when somebody cancels", async () => {
    const a = await account("pro");
    const s = await store(a.id);
    await platform.accounts.cancel(a.id);
    expect((await platform.accounts.resume(a.id)).subscription!.cancelAtPeriodEnd).toBe(false);
    await platform.accounts.cancel(a.id);
    await pass(a.id, 20);
    expect(await code(env.shop(s.publicKey).store.get())).toBe("OK");
    await pass(a.id, 12);
    expect(await code(env.shop(s.publicKey).store.get())).toBe("STORE_SUSPENDED");
    expect(await invoices(a.id)).toHaveLength(1); // No month after the last one.
    expect(await code(store(a.id))).toBe("PLAN_LIMIT");
    const back = await platform.accounts.changePlan(a.id, "pro");
    expect(back.subscription!.status).toBe("active");
    expect(await code(env.shop(s.publicKey).store.get())).toBe("OK");
    expect((await q("SELECT count(*)::int AS n FROM products WHERE store_id=$1", [s.storeId]))[0].n).toBe(0); // And nothing was deleted or added.
  });
});

it("the overview adds up, and tells nothing about customers", async () => {
  const o = await platform.overview();
  const [{ n: stores }] = await q("SELECT count(*)::int AS n FROM stores");
  expect(o).toMatchObject({ stores, health: { missingMigrations: [], backupAgeHours: null } });
  const [{ n: running }] = await q(
    "SELECT sum(p.price)::int AS n FROM platform_subscriptions s JOIN platform_plans p ON p.id=s.plan_id WHERE s.status IN ('active','past_due')",
  );
  expect(o.monthly).toEqual([{ currency: "usd", amount: running }]);
  const buyer = await env.product(5);
  await env.buy(env.shop(), buyer.id);
  const everything = JSON.stringify([
    o,
    await platform.accounts.list(),
    await platform.stores.list(),
    await platform.invoices.list(),
    await platform.log(),
  ]);
  expect(everything).not.toContain("buyer@example.com");
  expect(everything).not.toContain("a-long-password");
});
