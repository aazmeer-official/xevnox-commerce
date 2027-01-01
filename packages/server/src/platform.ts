import type pg from "pg";
import { z } from "zod";
import { backupAge } from "./backups.js";
import { insertStore, many, newId, one, type Pool, pendingMigrations, type Q, tx } from "./db.js";
import { fail } from "./errors.js";
import { hashPassword } from "./passwords.js";
import { assertPassword, insertAdmin } from "./staff.js";

/**
 * Running stores for other people: accounts, plans, limits, usage and invoices. It decides who may use a store and what is owed.
 * It never moves money: somebody, or a job of yours, reports that an invoice was paid.
 */

// ---- Input ----
const amount = z.number().int().min(0).max(1_000_000_000_000);
const currency = z.string().regex(/^[a-z]{3}$/);
const limits = z
  .object({
    /** Refused when the number is reached. */
    stores: amount,
    products: amount,
    staff: amount,
    uploadBytes: amount,
    /** Requests per calendar month. Only reported: a shop is not switched off in the middle of a sale. */
    requests: amount,
  })
  .partial()
  .strict();
export type PlanLimits = z.infer<typeof limits>;
export const planInput = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    name: z.string().min(1).max(100),
    price: amount,
    currency,
    trialDays: z.number().int().min(0).max(365).default(0),
    limits: limits.default({}),
  })
  .strict();
export const planPatch = z
  .object({ name: z.string().min(1).max(100), price: amount, trialDays: z.number().int().min(0).max(365), limits, active: z.boolean() })
  .partial()
  .strict();
export const accountInput = z.object({ name: z.string().min(1).max(200), email: z.email().max(254), planId: z.string() }).strict();
export const storeInput = z
  .object({
    accountId: z.string(),
    name: z.string().min(1).max(200),
    currency: currency.default("usd"),
    timezone: z
      .string()
      .max(64)
      .refine((v) => Intl.supportedValuesOf("timeZone").includes(v) || v === "UTC", "Unknown time zone")
      .default("UTC"),
    taxInclusive: z.boolean().default(false),
    /** The first staff login of the store. */
    owner: z
      .object({ email: z.email().max(254), password: z.string().max(200) })
      .strict()
      .optional(),
  })
  .strict();

const log = (q: Q, action: string, target: string, data: object = {}) =>
  q.query("INSERT INTO platform_log (action,target,data) VALUES ($1,$2,$3)", [action, target, data]);

// ---- Plans ----
const PLAN = `id, name, price, currency, trial_days AS "trialDays", limits, active`;
export const listPlans = (q: Q) => many(q, `SELECT ${PLAN} FROM platform_plans ORDER BY active DESC, price, id`);
export async function createPlan(pool: Pool, p: z.infer<typeof planInput>) {
  await pool.query("INSERT INTO platform_plans (id,name,price,currency,trial_days,limits) VALUES ($1,$2,$3,$4,$5,$6)", [
    p.id,
    p.name,
    p.price,
    p.currency,
    p.trialDays,
    p.limits,
  ]);
  await log(pool, "plan.created", p.id, p);
  return one(pool, `SELECT ${PLAN} FROM platform_plans WHERE id=$1`, [p.id]);
}
/** A new price counts from the next invoice on. New limits count at once, and take nothing away that exists already. */
export async function updatePlan(pool: Pool, id: string, p: z.infer<typeof planPatch>) {
  const row = await one(
    pool,
    `UPDATE platform_plans SET name=COALESCE($2,name), price=COALESCE($3,price), trial_days=COALESCE($4,trial_days), limits=COALESCE($5,limits), active=COALESCE($6,active) WHERE id=$1 RETURNING ${PLAN}`,
    [id, p.name ?? null, p.price ?? null, p.trialDays ?? null, p.limits ?? null, p.active ?? null],
  );
  if (!row) fail("NOT_FOUND", "Plan not found");
  await log(pool, "plan.updated", id, p);
  return row;
}
const openPlan = async (c: Q, id: string) =>
  (await one(c, "SELECT * FROM platform_plans WHERE id=$1 AND active", [id])) ?? fail("NOT_FOUND", "There is no active plan with this id");

// ---- Usage and limits ----
export interface PlatformUsage {
  stores: number;
  products: number;
  staff: number;
  uploadBytes: number;
  requests: number;
}
/** What the stores of an account hold now. Requests are those of this calendar month (UTC), and up to a minute late. */
const usageOf = (q: Q, accountId: string) =>
  one<PlatformUsage>(
    q,
    `WITH mine AS (SELECT id FROM stores WHERE account_id=$1 AND suspended_for IS DISTINCT FROM 'ended')
    SELECT (SELECT count(*)::int FROM mine) AS stores, (SELECT count(*)::int FROM products WHERE store_id IN (SELECT id FROM mine) AND status<>'archived') AS products,
      (SELECT count(*)::int FROM admin_users WHERE store_id IN (SELECT id FROM mine)) AS staff,
      (SELECT COALESCE(sum(upload_bytes),0)::bigint FROM store_usage WHERE store_id IN (SELECT id FROM mine)) AS "uploadBytes",
      (SELECT COALESCE(sum(requests),0)::bigint FROM store_usage WHERE store_id IN (SELECT id FROM mine) AND day >= date_trunc('month', now() AT TIME ZONE 'UTC')::date) AS requests`,
    [accountId],
  ) as Promise<PlatformUsage>;
type Counted = "stores" | "products" | "staff" | "uploadBytes";
const WORDS: Record<Counted, string> = { stores: "stores", products: "products", staff: "staff logins", uploadBytes: "bytes of uploads" };
async function assertAccountRoom(c: pg.PoolClient, accountId: string, what: Counted, more: number) {
  // Everybody who adds something for this account waits here, so two requests cannot both take the last place.
  const found = await one(c, "SELECT 1 FROM platform_accounts WHERE id=$1 FOR NO KEY UPDATE", [accountId]);
  if (!found) fail("NOT_FOUND", "Account not found");
  const plan = await one(
    c,
    "SELECT p.limits FROM platform_subscriptions s JOIN platform_plans p ON p.id=s.plan_id WHERE s.account_id=$1 AND s.status<>'cancelled'",
    [accountId],
  );
  if (!plan) fail("PLAN_LIMIT", "This account has no running subscription");
  const limit = (plan.limits as PlanLimits)[what];
  if (limit === undefined) return;
  const used = (await usageOf(c, accountId))[what];
  if (used + more > limit) fail("PLAN_LIMIT", `The plan allows ${limit} ${WORDS[what]}`, { limit, used });
}
/** Called in the transaction that adds something to a store. Costs one short query for stores that belong to no account. */
export async function assertRoom(c: pg.PoolClient, storeId: string, what: Counted, more = 1) {
  const accountId = (await one(c, "SELECT account_id FROM stores WHERE id=$1", [storeId]))?.account_id;
  if (accountId) await assertAccountRoom(c, accountId, what, more);
}
/** Counts an upload, or refuses it before anything is stored. */
export const countUpload = (pool: Pool, storeId: string, bytes: number) =>
  tx(pool, async (c) => {
    if (bytes > 0) await assertRoom(c, storeId, "uploadBytes", bytes);
    await c.query(
      "INSERT INTO store_usage (store_id,day,upload_bytes) VALUES ($1,current_date,$2) ON CONFLICT (store_id,day) DO UPDATE SET upload_bytes=store_usage.upload_bytes+EXCLUDED.upload_bytes",
      [storeId, bytes],
    );
  });

// ---- Accounts ----
const SUBSCRIPTION = `s.id, s.plan_id AS "planId", s.status, s.period_start AS "periodStart", s.period_end AS "periodEnd", s.cancel_at_period_end AS "cancelAtPeriodEnd"`;
const INVOICE = `i.id, i.number, i.account_id AS "accountId", i.plan_name AS "planName", i.amount, i.currency, i.period_start AS "periodStart", i.period_end AS "periodEnd", i.status,
  i.due_at AS "dueAt", i.settled_at AS "settledAt", i.reference, i.status='open' AND i.due_at < now() AS overdue`;
const STORE = `id, name, currency, timezone, status, suspended_for AS "suspendedFor", account_id AS "accountId", created_at AS "createdAt"`;
export const listAccounts = (q: Q, f: { search?: string; limit: number; offset: number }) =>
  many(
    q,
    `SELECT a.id, a.name, a.email, a.created_at AS "createdAt", s.plan_id AS "planId", s.status AS "subscriptionStatus", (SELECT count(*)::int FROM stores WHERE account_id=a.id) AS stores,
      (SELECT count(*)::int FROM platform_invoices i WHERE i.account_id=a.id AND i.status='open') AS "openInvoices"
    FROM platform_accounts a LEFT JOIN platform_subscriptions s ON s.account_id=a.id AND s.status<>'cancelled'
    WHERE $1::text IS NULL OR strpos(lower(a.name || ' ' || a.email), lower($1)) > 0 ORDER BY a.created_at DESC, a.id LIMIT $2 OFFSET $3`,
    [f.search ?? null, f.limit, f.offset],
  );
export async function getAccount(q: Q, id: string) {
  const account = await one(q, `SELECT id, name, email, created_at AS "createdAt" FROM platform_accounts WHERE id=$1`, [id]);
  if (!account) fail("NOT_FOUND", "Account not found");
  const subscription = await one(
    q,
    `SELECT ${SUBSCRIPTION} FROM platform_subscriptions s WHERE account_id=$1 ORDER BY ended_at DESC NULLS FIRST, created_at DESC LIMIT 1`,
    [id],
  );
  const plan = subscription && (await one(q, `SELECT ${PLAN} FROM platform_plans WHERE id=$1`, [subscription.planId]));
  const usage = await usageOf(q, id);
  return {
    ...account,
    subscription: subscription ?? null,
    plan: plan ?? null,
    usage,
    /** Limits of the plan that are exceeded, for example after a downgrade or a busy month. */
    over: (Object.keys(usage) as (keyof PlatformUsage)[]).filter((k) => usage[k] > (plan?.limits[k] ?? Number.POSITIVE_INFINITY)),
    stores: await many(q, `SELECT ${STORE} FROM stores WHERE account_id=$1 ORDER BY created_at, id`, [id]),
    invoices: await many(q, `SELECT ${INVOICE} FROM platform_invoices i WHERE account_id=$1 ORDER BY number DESC LIMIT 24`, [id]),
  };
}
const DUE_DAYS = 7;
/** An unpaid store goes on for two weeks after the due date. */
const GRACE_DAYS = 14;
async function invoice(c: Q, subscriptionId: string) {
  await c.query(
    `INSERT INTO platform_invoices (id,account_id,subscription_id,plan_name,amount,currency,period_start,period_end,due_at)
    SELECT $2, s.account_id, s.id, p.name, p.price, p.currency, s.period_start, s.period_end, s.period_start + make_interval(days => ${DUE_DAYS})
    FROM platform_subscriptions s JOIN platform_plans p ON p.id=s.plan_id WHERE s.id=$1 AND p.price > 0 ON CONFLICT (subscription_id, period_start) DO NOTHING`,
    [subscriptionId, newId("inv")],
  );
}
async function subscribe(c: Q, accountId: string, plan: { id: string; trial_days: number }) {
  const id = newId("sub");
  const trial = plan.trial_days > 0;
  await c.query(
    `INSERT INTO platform_subscriptions (id,account_id,plan_id,status,anchor,months,period_start,period_end)
    SELECT $1,$2,$3,$4, start, $6, now(), CASE WHEN $5::int > 0 THEN start ELSE start + interval '1 month' END FROM (SELECT now() + make_interval(days => $5::int) AS start) t`,
    [id, accountId, plan.id, trial ? "trialing" : "active", plan.trial_days, trial ? 0 : 1],
  );
  if (!trial) await invoice(c, id);
  return id;
}
export async function createAccount(pool: Pool, b: z.infer<typeof accountInput>) {
  const id = newId("acc");
  await tx(pool, async (c) => {
    const plan = await openPlan(c, b.planId);
    await c.query("INSERT INTO platform_accounts (id,name,email) VALUES ($1,$2,$3)", [id, b.name, b.email.toLowerCase()]);
    await subscribe(c, id, plan);
    await log(c, "account.created", id, { name: b.name, planId: b.planId });
  });
  return getAccount(pool, id);
}
const current = async (c: Q, accountId: string) => {
  if (!(await one(c, "SELECT 1 FROM platform_accounts WHERE id=$1 FOR NO KEY UPDATE", [accountId]))) fail("NOT_FOUND", "Account not found");
  return one(c, "SELECT * FROM platform_subscriptions WHERE account_id=$1 AND status<>'cancelled' FOR UPDATE", [accountId]);
};
/** Another plan counts at once for the limits, and from the next invoice on for the price. An account whose subscription ended starts a new one. */
export async function changePlan(pool: Pool, accountId: string, planId: string) {
  await tx(pool, async (c) => {
    const sub = await current(c, accountId);
    const plan = await openPlan(c, planId);
    if (!sub) {
      await subscribe(c, accountId, { ...plan, trial_days: 0 }); // A trial is for getting to know it, so there is one.
      await c.query("UPDATE stores SET status='active', suspended_for=NULL WHERE account_id=$1 AND suspended_for='ended'", [accountId]);
    } else await c.query("UPDATE platform_subscriptions SET plan_id=$2, cancel_at_period_end=false WHERE id=$1", [sub.id, planId]);
    const used = await usageOf(c, accountId);
    const over = (Object.keys(WORDS) as Counted[]).filter((k) => used[k] > ((plan.limits as PlanLimits)[k] ?? Number.POSITIVE_INFINITY));
    if (over.length) fail("PLAN_LIMIT", `The account uses more than this plan allows: ${over.map((k) => WORDS[k]).join(", ")}`, { over });
    await log(c, "subscription.plan", accountId, { from: sub?.plan_id ?? null, to: planId });
  });
  return getAccount(pool, accountId);
}
/** Ends at the end of the period that is paid, or can be taken back until then. */
export async function setCancelled(pool: Pool, accountId: string, cancel: boolean) {
  await tx(pool, async (c) => {
    const sub = (await current(c, accountId)) ?? fail("NOT_FOUND", "This account has no running subscription");
    await c.query("UPDATE platform_subscriptions SET cancel_at_period_end=$2 WHERE id=$1", [sub.id, cancel]);
    await log(c, cancel ? "subscription.cancel" : "subscription.resume", accountId);
  });
  return getAccount(pool, accountId);
}

// ---- Stores ----
export const listStores = (q: Q, f: { search?: string; limit: number; offset: number }) =>
  many(
    q,
    `SELECT ${STORE} FROM stores WHERE $1::text IS NULL OR strpos(lower(name || ' ' || id), lower($1)) > 0 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`,
    [f.search ?? null, f.limit, f.offset],
  );
/** A whole store in one transaction: the row, its keys, its first location and its owner. The keys are shown once. */
export async function provisionStore(pool: Pool, b: z.infer<typeof storeInput>) {
  if (b.owner) assertPassword(b.owner.password);
  const passwordHash = b.owner && (await hashPassword(b.owner.password));
  return tx(pool, async (c) => {
    await assertAccountRoom(c, b.accountId, "stores", 1);
    if (b.owner) await assertAccountRoom(c, b.accountId, "staff", 1);
    const keys = await insertStore(c, b.name, b);
    await c.query("UPDATE stores SET account_id=$2 WHERE id=$1", [keys.storeId, b.accountId]);
    if (b.owner)
      await insertAdmin(c, { storeId: keys.storeId, email: b.owner.email, passwordHash: passwordHash!, role: "owner", actor: "platform" });
    await log(c, "store.created", keys.storeId, { accountId: b.accountId, name: b.name });
    return keys;
  });
}
export async function setStoreStatus(pool: Pool, storeId: string, status: "active" | "suspended") {
  const row = await one(pool, `UPDATE stores SET status=$2, suspended_for=$3 WHERE id=$1 RETURNING ${STORE}`, [
    storeId,
    status,
    status === "suspended" ? "operator" : null,
  ]);
  if (!row) fail("NOT_FOUND", "There is no store with this id");
  await pool.query("INSERT INTO audit_logs (store_id,actor,action,target) VALUES ($1,'system',$2,$1)", [storeId, `store.${status}`]);
  await log(pool, `store.${status}`, storeId);
  return row;
}

// ---- Invoices ----
export const listInvoices = (q: Q, f: { status?: string; limit: number; offset: number }) =>
  many(
    q,
    `SELECT ${INVOICE}, a.name AS "accountName" FROM platform_invoices i JOIN platform_accounts a ON a.id=i.account_id WHERE $1::text IS NULL OR i.status=$1 ORDER BY i.number DESC LIMIT $2 OFFSET $3`,
    [f.status ?? null, f.limit, f.offset],
  );
/** Reports that the money is there, or that it is not owed any more. What was suspended for it comes back. */
export async function settleInvoice(pool: Pool, id: string, status: "paid" | "void", reference: string) {
  await tx(pool, async (c) => {
    const found = (await one(c, "SELECT account_id FROM platform_invoices WHERE id=$1", [id])) ?? fail("NOT_FOUND", "Invoice not found");
    await current(c, found.account_id); // The same lock as the billing job, in the same order.
    const row = await one(c, "SELECT status, reference FROM platform_invoices WHERE id=$1 FOR UPDATE", [id]);
    if (row.status === status && row.reference === reference) return; // The same message again.
    if (row.status !== "open") fail("CONFLICT", `This invoice is already ${row.status}`);
    await c.query("UPDATE platform_invoices SET status=$2, reference=$3, settled_at=now() WHERE id=$1", [id, status, reference]);
    await log(c, `invoice.${status}`, id, { reference });
    if (await one(c, "SELECT 1 FROM platform_invoices WHERE account_id=$1 AND status='open' AND due_at < now()", [found.account_id]))
      return;
    await c.query("UPDATE platform_subscriptions SET status='active' WHERE account_id=$1 AND status='past_due'", [found.account_id]);
    await c.query("UPDATE stores SET status='active', suspended_for=NULL WHERE account_id=$1 AND suspended_for='payment'", [
      found.account_id,
    ]);
  });
  return one(pool, `SELECT ${INVOICE} FROM platform_invoices i WHERE id=$1`, [id]);
}

// ---- What happens with time ----
/** Starts new periods, writes invoices, and follows up on those that stay unpaid. May run on any number of servers. */
export async function runBilling(pool: Pool): Promise<void> {
  /** One account per transaction. The lock on the account comes first, like everywhere else. */
  const each = async (sql: string, run: (c: pg.PoolClient, accountId: string) => Promise<void>) => {
    for (const { account_id } of await many(pool, sql))
      await tx(pool, async (c) => {
        await c.query("SELECT 1 FROM platform_accounts WHERE id=$1 FOR NO KEY UPDATE", [account_id]);
        await run(c, account_id);
      });
  };
  // A server that was off for months catches up one period after the other.
  for (let round = 0; round < 36; round++) {
    let moved = 0;
    await each(
      "SELECT account_id FROM platform_subscriptions WHERE status<>'cancelled' AND period_end <= now() LIMIT 200",
      async (c, accountId) => {
        const sub = await one(
          c,
          "SELECT id, cancel_at_period_end FROM platform_subscriptions WHERE account_id=$1 AND status<>'cancelled' AND period_end <= now() FOR UPDATE",
          [accountId],
        );
        if (!sub) return;
        moved++;
        if (sub.cancel_at_period_end) {
          await c.query("UPDATE platform_subscriptions SET status='cancelled', ended_at=now() WHERE id=$1", [sub.id]);
          await c.query(
            "UPDATE stores SET status='suspended', suspended_for='ended' WHERE account_id=$1 AND suspended_for IS DISTINCT FROM 'operator'",
            [accountId],
          );
          await log(c, "subscription.ended", accountId);
          return;
        }
        await c.query(
          `UPDATE platform_subscriptions SET status=CASE WHEN status='trialing' THEN 'active' ELSE status END, months=months+1, period_start=period_end,
          period_end=anchor + make_interval(months => months+1) WHERE id=$1`,
          [sub.id],
        );
        await invoice(c, sub.id);
      },
    );
    if (!moved) break;
  }
  await each(
    "SELECT DISTINCT i.account_id FROM platform_invoices i JOIN platform_subscriptions s ON s.id=i.subscription_id WHERE i.status='open' AND i.due_at < now() AND s.status='active'",
    async (c, accountId) => {
      const { rowCount } = await c.query(
        "UPDATE platform_subscriptions s SET status='past_due' WHERE account_id=$1 AND status='active' AND EXISTS (SELECT 1 FROM platform_invoices i WHERE i.account_id=$1 AND i.status='open' AND i.due_at < now())",
        [accountId],
      );
      if (rowCount) await log(c, "subscription.past_due", accountId);
    },
  );
  const late = `i.status='open' AND i.due_at < now() - interval '${GRACE_DAYS} days'`;
  await each(
    `SELECT DISTINCT i.account_id FROM platform_invoices i JOIN stores s ON s.account_id=i.account_id WHERE ${late} AND s.status='active'`,
    async (c, accountId) => {
      const { rowCount } = await c.query(
        `UPDATE stores SET status='suspended', suspended_for='payment' WHERE account_id=$1 AND status='active' AND EXISTS (SELECT 1 FROM platform_invoices i WHERE i.account_id=$1 AND ${late})`,
        [accountId],
      );
      if (rowCount) await log(c, "stores.suspended_for_payment", accountId, { stores: rowCount });
    },
  );
}

// ---- The whole platform at a glance ----
export async function overview(pool: Pool, jobs: Record<string, number>) {
  const counts = (await one(
    pool,
    `SELECT (SELECT count(*)::int FROM stores) AS stores, (SELECT count(*)::int FROM stores WHERE status='suspended') AS "suspendedStores", (SELECT count(*)::int FROM platform_accounts) AS accounts,
      (SELECT COALESCE(sum(requests),0)::bigint FROM store_usage WHERE day > current_date - 30) AS "requests30Days", (SELECT count(*)::int FROM orders WHERE created_at > now() - interval '30 days') AS "orders30Days",
      pg_database_size(current_database())::bigint AS "databaseBytes"`,
  ))!;
  return {
    ...counts,
    subscriptions: await many(pool, "SELECT status, count(*)::int AS count FROM platform_subscriptions GROUP BY 1 ORDER BY 1"),
    /** What running subscriptions bring in per month, without trials, by currency. */
    monthly: await many(
      pool,
      "SELECT p.currency, sum(p.price)::bigint AS amount FROM platform_subscriptions s JOIN platform_plans p ON p.id=s.plan_id WHERE s.status IN ('active','past_due') AND p.price > 0 GROUP BY 1 ORDER BY 1",
    ),
    openInvoices: await many(
      pool,
      "SELECT currency, count(*)::int AS count, sum(amount)::bigint AS amount, (count(*) FILTER (WHERE due_at < now()))::int AS overdue FROM platform_invoices WHERE status='open' GROUP BY 1 ORDER BY 1",
    ),
    health: {
      missingMigrations: await pendingMigrations(pool),
      /** Hours since the last backup, or null when deploy/backup.sh never ran. */
      backupAgeHours: await backupAge(pool),
      /** When each background job of this server last finished. */
      jobs: Object.fromEntries(Object.entries(jobs).map(([name, at]) => [name, new Date(at).toISOString()])),
    },
  };
}
export const platformLog = (q: Q, f: { limit: number; offset: number }) =>
  many(q, `SELECT id, action, target, data, created_at AS "createdAt" FROM platform_log ORDER BY id DESC LIMIT $1 OFFSET $2`, [
    f.limit,
    f.offset,
  ]);
