import { audit, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { enqueue } from "./email.js";
import { fail } from "./errors.js";
import { hashPassword } from "./passwords.js";
import { assertPassword } from "./staff.js";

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
/** For staff. Same response whether or not there is such a login. */
export async function requestStaffReset(pool: Pool, email: string, server: string | undefined) {
  await tx(pool, async (c) => {
    const person = await one(c, "SELECT id, store_id, email FROM admin_users WHERE email=$1", [email.toLowerCase()]);
    if (!person) return;
    const token = newToken();
    const hash = sha256(token);
    await c.query("INSERT INTO admin_reset_tokens (token_hash,store_id,admin_id,expires_at) VALUES ($1,$2,$3, now() + interval '1 hour')", [
      hash,
      person.store_id,
      person.id,
    ]);
    await enqueue(c, person.store_id, person.email, "staff_password_reset", { token, server }, `staff-reset:${hash}`);
  });
}
/** Changes only the password. Whoever has two-step sign-in still needs the code, so the mailbox alone opens nothing. */
export async function setStaffPassword(c: Q, person: { id: string; store_id: string }, passwordHash: string, actor: string) {
  await c.query("UPDATE admin_users SET password_hash=$2 WHERE id=$1", [person.id, passwordHash]);
  await c.query("DELETE FROM admin_sessions WHERE admin_id=$1", [person.id]);
  await c.query("DELETE FROM admin_reset_tokens WHERE admin_id=$1", [person.id]);
  await audit(c, person.store_id, actor, "staff.password_reset", person.id);
}
export async function confirmStaffReset(pool: Pool, token: string, password: string) {
  assertPassword(password);
  const passwordHash = await hashPassword(password);
  await tx(pool, async (c) => {
    const person = await one(
      c,
      `DELETE FROM admin_reset_tokens t USING admin_users u WHERE t.token_hash=$1 AND t.expires_at > now() AND u.id=t.admin_id RETURNING u.id, u.store_id, u.email`,
      [sha256(token)],
    );
    if (!person) fail("VALIDATION_ERROR", "This link is invalid or has expired");
    await setStaffPassword(c, person, passwordHash, person.email);
  });
}
/** From the command line, when no email arrives. */
export async function resetStaffPassword(pool: Pool, email: string, password: string) {
  assertPassword(password);
  const passwordHash = await hashPassword(password);
  await tx(pool, async (c) => {
    const person = await one(c, "SELECT id, store_id FROM admin_users WHERE email=$1 FOR UPDATE", [email.toLowerCase()]);
    if (!person) fail("NOT_FOUND", "There is no staff login with this email");
    await setStaffPassword(c, person, passwordHash, "system");
  });
}
export async function verifyEmail(pool: Pool, storeId: string, token: string) {
  await tx(pool, async (c) => {
    const id = await consume(c, storeId, token, "verify");
    await c.query("UPDATE customers SET email_verified_at=now() WHERE store_id=$1 AND id=$2", [storeId, id]);
  });
}
