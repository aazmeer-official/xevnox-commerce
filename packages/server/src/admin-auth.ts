import { hashPassword, verifyPassword } from "./customers.js";
import { newId, newToken, one, sha256, type Pool } from "./db.js";
import { fail } from "./errors.js";

export async function createAdminUser(pool: Pool, storeId: string, email: string, password: string) {
  if (password.length < 12) fail("VALIDATION_ERROR", "Admin password needs at least 12 characters");
  const id = newId("adm");
  await pool.query("INSERT INTO admin_users VALUES ($1,$2,$3,$4)", [id, storeId, email.toLowerCase(), await hashPassword(password)]);
  return id;
}
export async function adminLogin(pool: Pool, email: string, password: string) {
  const row = await one(pool, "SELECT * FROM admin_users WHERE email=$1", [email.toLowerCase()]);
  const ok = await verifyPassword(password, row?.password_hash ?? `${"0".repeat(32)}:${"0".repeat(128)}`);
  if (!row || !ok) fail("UNAUTHORIZED", "Invalid email or password");
  const token = newToken();
  await pool.query("INSERT INTO admin_sessions VALUES ($1,$2,$3, now() + interval '8 hours')", [sha256(token), row.store_id, row.id]);
  return { token };
}
