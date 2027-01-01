import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

pg.types.setTypeParser(20, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error("bigint overflow");
  return n;
});

export type Pool = pg.Pool;
export type Q = pg.Pool | pg.PoolClient;
export const createPool = (url: string, options: { max?: number } = {}): Pool => {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.max ?? 10,
    statement_timeout: 10_000,
    // Waiting forever for a connection would pile up requests. Failing after a while lets a load balancer react.
    connectionTimeoutMillis: 10_000,
    idle_in_transaction_session_timeout: 30_000,
  });
  // An idle connection that drops (database restart) is replaced by the pool. Without a listener it would end the process.
  pool.on("error", (e) => console.error("database connection lost:", e.message));
  return pool;
};

export const newId = (prefix: string): string => `${prefix}_${randomBytes(12).toString("hex")}`;
export const newToken = (): string => randomBytes(32).toString("base64url");
export const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");

const RETRYABLE = new Set(["40P01", "40001"]);
/**
 * Runs fn in a transaction. A deadlock rolls everything back and runs it again, so fn must not call other systems:
 * providers, plugins and emails are always used before or after a transaction, never inside one.
 */
export async function tx<T>(pool: Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    let broken: Error | undefined;
    // A connection can die between two queries, for example when the database restarts. Without a listener that would end the whole process.
    const dropped = (e: Error) => {
      broken = e;
    };
    client.on("error", dropped);
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      // A failing ROLLBACK (for example a dropped connection) must never replace the error that caused it.
      await client.query("ROLLBACK").catch((e: Error) => {
        broken = e;
      });
      if (broken || attempt >= 4 || !RETRYABLE.has((error as { code?: string })?.code ?? "")) throw error;
    } finally {
      client.off("error", dropped);
      // Passing an error makes the pool discard the connection instead of reusing it mid-transaction.
      client.release(broken);
    }
    await new Promise((r) => setTimeout(r, 10 * attempt + Math.random() * 20));
  }
}
/** For figures that have to agree with each other: every query sees the same moment of the data, on one connection. */
export async function snapshot<T>(pool: Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  return tx(pool, async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    return fn(c);
  });
}
export async function one<T = any>(q: Q, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q.query(sql, params)).rows[0] as T | undefined;
}
export async function many<T = any>(q: Q, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await q.query(sql, params)).rows as T[];
}

const MIGRATIONS = new URL("../migrations/", import.meta.url);
const migrationFiles = async () => (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();

/** Applies missing migrations in one transaction: either all of them or none. `upTo` stops after that file and exists for upgrade tests. */
export async function migrate(pool: Pool, options: { upTo?: string } = {}): Promise<string[]> {
  const applied: string[] = [];
  await tx(pool, async (c) => {
    // Large tables may need longer than a normal query, but waiting for a lock must not block a running shop for long.
    await c.query("SET LOCAL statement_timeout = 0; SET LOCAL lock_timeout = '15s'; SET LOCAL idle_in_transaction_session_timeout = 0");
    await c.query("SELECT pg_advisory_xact_lock(727274)");
    await c.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)");
    await c.query(
      "ALTER TABLE migrations ADD COLUMN IF NOT EXISTS checksum text, ADD COLUMN IF NOT EXISTS applied_at timestamptz DEFAULT now()",
    );
    for (const name of await migrationFiles()) {
      if (options.upTo && name > options.upTo) break;
      const sql = await readFile(new URL(name, MIGRATIONS), "utf8");
      const done = await one(c, "SELECT checksum FROM migrations WHERE name=$1", [name]);
      if (done) {
        if (done.checksum && done.checksum !== sha256(sql))
          throw new Error(`${name} was changed after it had been applied. Add a new migration instead.`);
        if (!done.checksum) await c.query("UPDATE migrations SET checksum=$2 WHERE name=$1", [name, sha256(sql)]);
        continue;
      }
      await c.query(sql);
      await c.query("INSERT INTO migrations (name, checksum) VALUES ($1,$2)", [name, sha256(sql)]);
      applied.push(name);
    }
  });
  return applied;
}
export async function pendingMigrations(pool: Pool): Promise<string[]> {
  const { found } = (await one(pool, "SELECT to_regclass('migrations') IS NOT NULL AS found"))!;
  const done = new Set(found ? (await many(pool, "SELECT name FROM migrations")).map((r) => r.name) : []);
  return (await migrationFiles()).filter((f) => !done.has(f));
}

export interface StoreOptions {
  currency?: string;
  taxInclusive?: boolean;
  timezone?: string;
}
export async function insertStore(c: Q, name: string, options: StoreOptions = {}) {
  const storeId = newId("store");
  await c.query("INSERT INTO stores (id,name,currency,tax_inclusive,timezone) VALUES ($1,$2,$3,$4,$5)", [
    storeId,
    name,
    options.currency ?? "usd",
    options.taxInclusive ?? false,
    options.timezone ?? "UTC",
  ]);
  await c.query("INSERT INTO locations (id,store_id,name) VALUES ($1,$2,'Main')", [newId("loc"), storeId]);
  return {
    storeId,
    publicKey: (await createApiKey(c, storeId, "public")).key,
    secretKey: (await createApiKey(c, storeId, "secret")).key,
  };
}
export const createStore = (pool: Pool, name: string, options: StoreOptions = {}) => tx(pool, (c) => insertStore(c, name, options));

/** Which rows of api_keys still open something. Every place that looks up a key uses this. */
export const KEY_WORKS = "revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())";
export interface ApiKeyLimits {
  /** Without this, a secret key may do everything a server key can. */
  permissions?: readonly string[] | null;
  expiresAt?: string | Date | null;
}
/** The full key is returned once. Only its hash and last four characters are stored. */
export async function createApiKey(q: Q, storeId: string, kind: "public" | "secret", name = "default", limits: ApiKeyLimits = {}) {
  const key = `${kind === "public" ? "pk" : "sk"}_${newToken()}`;
  const id = newId("key");
  await q.query("INSERT INTO api_keys (id,key_hash,store_id,kind,name,hint,permissions,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [
    id,
    sha256(key),
    storeId,
    kind,
    name,
    key.slice(-4),
    limits.permissions ?? null,
    limits.expiresAt ?? null,
  ]);
  return { id, key, kind, name };
}

export async function audit(q: Q, storeId: string, actor: string, action: string, target: string, data: object = {}) {
  await q.query("INSERT INTO audit_logs (store_id,actor,action,target,data) VALUES ($1,$2,$3,$4,$5)", [
    storeId,
    actor,
    action,
    target,
    data,
  ]);
}
