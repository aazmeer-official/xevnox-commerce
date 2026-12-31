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
export const createPool = (url: string): Pool => new pg.Pool({ connectionString: url, max: 10, statement_timeout: 10_000 });

export const newId = (prefix: string): string => `${prefix}_${randomBytes(12).toString("hex")}`;
export const newToken = (): string => randomBytes(32).toString("base64url");
export const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");

export async function tx<T>(pool: Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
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
    throw error;
  } finally {
    // Passing an error makes the pool discard the connection instead of reusing it mid-transaction.
    client.release(broken);
  }
}
export async function one<T = any>(q: Q, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q.query(sql, params)).rows[0] as T | undefined;
}
export async function many<T = any>(q: Q, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await q.query(sql, params)).rows as T[];
}

export async function migrate(pool: Pool): Promise<string[]> {
  const dir = new URL("../migrations/", import.meta.url);
  const applied: string[] = [];
  await tx(pool, async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(727274)");
    await c.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)");
    for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      if (await one(c, "SELECT 1 FROM migrations WHERE name=$1", [name])) continue;
      await c.query(await readFile(new URL(name, dir), "utf8"));
      await c.query("INSERT INTO migrations VALUES ($1)", [name]);
      applied.push(name);
    }
  });
  return applied;
}

export interface StoreOptions {
  currency?: string;
  taxInclusive?: boolean;
  timezone?: string;
}
export async function createStore(pool: Pool, name: string, options: StoreOptions = {}) {
  const storeId = newId("store");
  return tx(pool, async (c) => {
    await c.query("INSERT INTO stores (id,name,currency,tax_inclusive,timezone) VALUES ($1,$2,$3,$4,$5)", [
      storeId,
      name,
      options.currency ?? "usd",
      options.taxInclusive ?? false,
      options.timezone ?? "UTC",
    ]);
    return {
      storeId,
      publicKey: (await createApiKey(c, storeId, "public")).key,
      secretKey: (await createApiKey(c, storeId, "secret")).key,
    };
  });
}

/** The full key is returned once. Only its hash and last four characters are stored. */
export async function createApiKey(q: Q, storeId: string, kind: "public" | "secret", name = "default") {
  const key = `${kind === "public" ? "pk" : "sk"}_${newToken()}`;
  const id = newId("key");
  await q.query("INSERT INTO api_keys (id,key_hash,store_id,kind,name,hint) VALUES ($1,$2,$3,$4,$5,$6)", [
    id,
    sha256(key),
    storeId,
    kind,
    name,
    key.slice(-4),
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
