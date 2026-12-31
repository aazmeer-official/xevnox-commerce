import { hashPassword } from "./customers.js";
import { audit, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { enqueue } from "./email.js";
import { fail } from "./errors.js";

export async function issueToken(q: Q, storeId: string, customerId: string, email: string, kind: "reset" | "verify") {
  const token = newToken();
  const hash = sha256(token);
  await q.query(`INSERT INTO auth_tokens (token_hash,store_id,customer_id,kind,expires_at) VALUES ($1,$2,$3,$4, now() + $5::interval)`, [
    hash,
    storeId,
    customerId,
    kind,
    kind === "reset" ? "1 hour" : "24 hours",
  ]);
  await enqueue(q, storeId, email, kind === "reset" ? "password_reset" : "verify_email", { token }, `${kind}:${hash}`);
}
async function consume(q: Q, storeId: string, token: string, kind: "reset" | "verify"): Promise<string> {
  const row = await one(
    q,
    `UPDATE auth_tokens SET used_at=now() WHERE token_hash=$1 AND store_id=$2 AND kind=$3
    AND used_at IS NULL AND expires_at > now() RETURNING customer_id`,
    [sha256(token), storeId, kind],
  );
  return row?.customer_id ?? fail("VALIDATION_ERROR", "This link is invalid or has expired");
}
/** Same response whether or not the account exists. */
export async function requestReset(pool: Pool, storeId: string, email: string) {
  await tx(pool, async (c) => {
    const user = await one(c, "SELECT id, email FROM customers WHERE store_id=$1 AND email=$2", [storeId, email.toLowerCase()]);
    if (user) await issueToken(c, storeId, user.id, user.email, "reset");
  });
}
export async function confirmReset(pool: Pool, storeId: string, token: string, password: string) {
  const passwordHash = await hashPassword(password);
  await tx(pool, async (c) => {
    const id = await consume(c, storeId, token, "reset");
    await c.query("UPDATE customers SET password_hash=$3 WHERE store_id=$1 AND id=$2", [storeId, id, passwordHash]);
    // A reset signs out every device and kills other reset links.
    await c.query("DELETE FROM sessions WHERE store_id=$1 AND customer_id=$2", [storeId, id]);
    await c.query("UPDATE auth_tokens SET used_at=now() WHERE customer_id=$1 AND kind='reset' AND used_at IS NULL", [id]);
    await audit(c, storeId, "customer", "customer.password_reset", id);
  });
}
export async function verifyEmail(pool: Pool, storeId: string, token: string) {
  await tx(pool, async (c) => {
    const id = await consume(c, storeId, token, "verify");
    await c.query("UPDATE customers SET email_verified_at=now() WHERE store_id=$1 AND id=$2", [storeId, id]);
  });
}
