import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { newId, newToken, one, sha256, type Pool, type Q } from "./db.js";
import { issueToken } from "./recovery.js";
import { fail } from "./errors.js";

const derive = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt, 64)).toString("hex")}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  const actual = await derive(password, Buffer.from(salt!, "hex"), 64);
  return timingSafeEqual(actual, Buffer.from(hash!, "hex"));
}
async function startSession(q: Q, storeId: string, customerId: string) {
  const token = newToken();
  await q.query("INSERT INTO sessions VALUES ($1,$2,$3, now() + interval '7 days')", [sha256(token), storeId, customerId]);
  return token;
}
const DUMMY = `${"0".repeat(32)}:${"0".repeat(128)}`;

export async function register(pool: Pool, storeId: string, email: string, password: string, name: string) {
  const id = newId("cus");
  const res = await pool.query("INSERT INTO customers (id,store_id,email,name,password_hash) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (store_id,email) DO NOTHING",
    [id, storeId, email.toLowerCase(), name, await hashPassword(password)]);
  if (!res.rowCount) fail("CONFLICT", "Unable to register with that email");
  await issueToken(pool, storeId, id, email.toLowerCase(), "verify");
  return { customer: { id, email: email.toLowerCase(), name }, token: await startSession(pool, storeId, id) };
}
export async function login(pool: Pool, storeId: string, email: string, password: string) {
  const row = await one(pool, "SELECT * FROM customers WHERE store_id=$1 AND email=$2", [storeId, email.toLowerCase()]);
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY);
  if (!row || !ok) fail("UNAUTHORIZED", "Invalid email or password");
  return { customer: { id: row.id, email: row.email, name: row.name }, token: await startSession(pool, storeId, row.id) };
}
export async function sessionCustomer(q: Q, storeId: string, token: string): Promise<{ id: string; email: string; name: string }> {
  const row = await one(q, `SELECT c.id, c.email, c.name FROM sessions s JOIN customers c ON c.store_id=s.store_id AND c.id=s.customer_id
    WHERE s.token_hash=$1 AND s.store_id=$2 AND s.expires_at > now()`, [sha256(token), storeId]);
  if (!row) fail("UNAUTHORIZED", "Session is invalid or expired");
  return row;
}
