import pg from "pg";
import { readFile, readdir } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";

pg.types.setTypeParser(20, (v) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new Error("bigint overflow"); return n; });

export type Pool = pg.Pool;
export type Q = pg.Pool | pg.PoolClient;
export const createPool = (url: string): Pool => new pg.Pool({ connectionString: url, max: 10, statement_timeout: 10_000 });

export const newId = (prefix: string): string => `${prefix}_${randomBytes(12).toString("hex")}`;
export const newToken = (): string => randomBytes(32).toString("base64url");
export const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");

export async function tx<T>(pool: Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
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

export async function createStore(pool: Pool, name: string, currency = "usd", taxInclusive = false) {
  const storeId = newId("store");
  const publicKey = `pk_${newToken()}`;
  const secretKey = `sk_${newToken()}`;
  await tx(pool, async (c) => {
    await c.query("INSERT INTO stores (id,name,currency,tax_inclusive) VALUES ($1,$2,$3,$4)", [storeId, name, currency, taxInclusive]);
    await c.query("INSERT INTO api_keys (key_hash,store_id,kind) VALUES ($1,$2,'public'),($3,$2,'secret')", [sha256(publicKey), storeId, sha256(secretKey)]);
  });
  return { storeId, publicKey, secretKey };
}
