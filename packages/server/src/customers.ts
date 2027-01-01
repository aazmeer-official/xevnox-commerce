import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Address } from "./checkout.js";
import { audit, many, newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { fail } from "./errors.js";
import { emit } from "./events.js";
import { issueToken } from "./recovery.js";

const derive = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt, 64)).toString("hex")}`;
}
/** Compared against when the account does not exist, so both cases take the same time. */
export const DUMMY_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;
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

export interface Customer {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}
const publicCustomer = (r: any): Customer => ({ id: r.id, email: r.email, name: r.name, emailVerified: !!r.email_verified_at });

export async function register(pool: Pool, storeId: string, email: string, password: string, name: string) {
  const passwordHash = await hashPassword(password);
  return tx(pool, async (c) => {
    const row = await one(
      c,
      "INSERT INTO customers (id,store_id,email,name,password_hash) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (store_id,email) DO NOTHING RETURNING *",
      [newId("cus"), storeId, email.toLowerCase(), name, passwordHash],
    );
    if (!row) fail("CONFLICT", "Unable to register with that email");
    await issueToken(c, storeId, row.id, row.email, "verify");
    await emit(c, storeId, "customer.created", { customer: publicCustomer(row) }, `customer.created:${row.id}`);
    return { customer: publicCustomer(row), token: await startSession(c, storeId, row.id) };
  });
}
export async function login(pool: Pool, storeId: string, email: string, password: string) {
  const row = await one(pool, "SELECT * FROM customers WHERE store_id=$1 AND email=$2", [storeId, email.toLowerCase()]);
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) fail("UNAUTHORIZED", "Invalid email or password");
  // Said only after the right password, so it tells a stranger nothing.
  if (row.disabled_at) fail("FORBIDDEN", "This account is blocked. Please contact the store.");
  return { customer: publicCustomer(row), token: await startSession(pool, storeId, row.id) };
}
export async function sessionCustomer(q: Q, storeId: string, token: string): Promise<Customer> {
  const row = await one(
    q,
    `SELECT c.* FROM sessions s JOIN customers c ON c.store_id=s.store_id AND c.id=s.customer_id
    WHERE s.token_hash=$1 AND s.store_id=$2 AND s.expires_at > now() AND c.disabled_at IS NULL`,
    [sha256(token), storeId],
  );
  return row ? publicCustomer(row) : fail("UNAUTHORIZED", "Session is invalid or expired");
}

/** Changing the password needs the current one and signs out every other device. */
export async function updateProfile(
  pool: Pool,
  storeId: string,
  customerId: string,
  sessionToken: string,
  patch: { name?: string; currentPassword?: string; newPassword?: string },
) {
  const row = await one(pool, "SELECT * FROM customers WHERE store_id=$1 AND id=$2", [storeId, customerId]);
  let passwordHash: string | null = null;
  if (patch.newPassword) {
    if (!(await verifyPassword(patch.currentPassword ?? "", row.password_hash))) fail("FORBIDDEN", "Current password is incorrect");
    passwordHash = await hashPassword(patch.newPassword);
  }
  return tx(pool, async (c) => {
    const updated = await one(
      c,
      "UPDATE customers SET name=COALESCE($3,name), password_hash=COALESCE($4,password_hash) WHERE store_id=$1 AND id=$2 RETURNING *",
      [storeId, customerId, patch.name ?? null, passwordHash],
    );
    if (passwordHash)
      await c.query("DELETE FROM sessions WHERE store_id=$1 AND customer_id=$2 AND token_hash<>$3", [
        storeId,
        customerId,
        sha256(sessionToken),
      ]);
    return publicCustomer(updated);
  });
}

/**
 * Deletes the account and removes personal data from past orders. The orders themselves stay, because the store needs
 * the amounts for its accounts. Refused while something is still waiting to be shipped or paid.
 */
export async function deleteAccount(pool: Pool, storeId: string, customerId: string, password: string) {
  const row = await one(pool, "SELECT * FROM customers WHERE store_id=$1 AND id=$2", [storeId, customerId]);
  if (!(await verifyPassword(password, row.password_hash))) fail("FORBIDDEN", "Password is incorrect");
  await erase(pool, storeId, customerId, "customer");
}
/** Also used by staff, when a customer asks the store by phone or email. */
export async function erase(pool: Pool, storeId: string, customerId: string, actor: string) {
  await tx(pool, async (c) => {
    const row =
      (await one(c, "SELECT * FROM customers WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, customerId])) ??
      fail("NOT_FOUND", "Customer not found");
    const mine = [storeId, customerId];
    if (
      await one(
        c,
        "SELECT 1 FROM orders WHERE store_id=$1 AND customer_id=$2 AND status<>'cancelled' AND fulfillment_status='unfulfilled'",
        mine,
      )
    )
      fail("CONFLICT", "There is an order that has not shipped yet. Delete the account after it ships or is cancelled.");
    if (await one(c, "SELECT 1 FROM checkouts WHERE store_id=$1 AND customer_id=$2 AND status IN ('pending','awaiting_payment')", mine))
      fail("CONFLICT", "There is an open checkout. Finish or cancel it first.");
    if (
      await one(
        c,
        "SELECT 1 FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.store_id=$1 AND o.customer_id=$2 AND r.status IN ('requested','approved','received')",
        mine,
      )
    )
      fail("CONFLICT", "There is an open return. Delete the account after it is finished.");
    const scrub =
      "email='deleted@account.invalid', shipping_address='{}', billing_address='{}', customer_id=NULL, note=NULL, metadata='{}'";
    await c.query("DELETE FROM emails WHERE store_id=$1 AND recipient=$2", [storeId, row.email]);
    // Event payloads contain copies of the customer's data. Messages from payment providers are kept: they hold amounts and references only.
    await c.query(
      "DELETE FROM events WHERE store_id=$1 AND (payload #>> '{order,customerId}' = $2 OR payload #>> '{customer,id}' = $2 OR payload #>> '{return,email}' = $3 OR payload #>> '{checkout,email}' = $3)",
      [...mine, row.email],
    );
    await c.query(
      "DELETE FROM order_links WHERE store_id=$1 AND order_id IN (SELECT id FROM orders WHERE store_id=$1 AND customer_id=$2)",
      mine,
    );
    await c.query(
      "UPDATE order_items SET metadata='{}' WHERE store_id=$1 AND order_id IN (SELECT id FROM orders WHERE store_id=$1 AND customer_id=$2)",
      mine,
    );
    await c.query(`UPDATE orders SET ${scrub} WHERE store_id=$1 AND customer_id=$2`, mine);
    await c.query(
      `UPDATE checkouts SET ${scrub}, lines=(SELECT COALESCE(jsonb_agg(l - 'metadata'),'[]') FROM jsonb_array_elements(lines) l) WHERE store_id=$1 AND customer_id=$2`,
      mine,
    );
    await c.query(
      "UPDATE gift_cards SET recipient_email=NULL, recipient_name=NULL, message=NULL WHERE store_id=$1 AND (customer_id=$2 OR recipient_email=$3)",
      [...mine, row.email],
    );
    await c.query("UPDATE reviews SET author='Former customer', customer_id=NULL WHERE store_id=$1 AND customer_id=$2", mine);
    await c.query(
      "UPDATE carts SET customer_id=NULL, status=CASE WHEN status='active' THEN 'expired' ELSE status END WHERE store_id=$1 AND customer_id=$2",
      mine,
    );
    await c.query("DELETE FROM customers WHERE store_id=$1 AND id=$2", mine);
    await audit(c, storeId, actor, "customer.deleted", customerId);
    await emit(c, storeId, "customer.deleted", { customerId });
  });
}
/** Everything the store holds about one person, for a request under a privacy law. */
export async function exportData(q: Q, storeId: string, customerId: string) {
  const mine = [storeId, customerId];
  const [profile, addresses, orders, returns, reviews, giftCards] = await Promise.all([
    one(
      q,
      `SELECT id, email, name, email_verified_at AS "emailVerifiedAt", tax_exempt AS "taxExempt", created_at AS "createdAt" FROM customers WHERE store_id=$1 AND id=$2`,
      mine,
    ),
    listAddresses(q, storeId, customerId),
    many(
      q,
      `SELECT o.number, o.email, o.currency, o.total, o.status, o.shipping_address AS "shippingAddress", o.billing_address AS "billingAddress", o.note, o.created_at AS "createdAt",
      (SELECT json_agg(json_build_object('title',i.title,'sku',i.sku,'quantity',i.quantity,'unitPrice',i.unit_price)) FROM order_items i WHERE i.order_id=o.id) AS items FROM orders o WHERE o.store_id=$1 AND o.customer_id=$2 ORDER BY o.number`,
      mine,
    ),
    many(
      q,
      `SELECT r.number, r.status, r.reason, r.created_at AS "createdAt" FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.store_id=$1 AND o.customer_id=$2 ORDER BY r.number`,
      mine,
    ),
    many(
      q,
      `SELECT p.title AS product, r.rating, r.title, r.body, r.status, r.created_at AS "createdAt" FROM reviews r JOIN products p ON p.id=r.product_id WHERE r.store_id=$1 AND r.customer_id=$2 ORDER BY r.created_at`,
      mine,
    ),
    many(
      q,
      `SELECT code_hint AS hint, balance, currency, expires_at AS "expiresAt" FROM gift_cards WHERE store_id=$1 AND customer_id=$2`,
      mine,
    ),
  ]);
  return { exportedAt: new Date().toISOString(), profile, addresses, orders, returns, reviews, giftCards };
}

// ---- Saved addresses ----
const ADDRESS = `SELECT id, address, is_default AS "isDefault" FROM addresses`;
export const listAddresses = (q: Q, storeId: string, customerId: string) =>
  many(q, `${ADDRESS} WHERE store_id=$1 AND customer_id=$2 ORDER BY is_default DESC, created_at`, [storeId, customerId]);
export async function saveAddress(
  pool: Pool,
  storeId: string,
  customerId: string,
  input: { id?: string; address: Address; isDefault?: boolean },
) {
  return tx(pool, async (c) => {
    await one(c, "SELECT 1 FROM customers WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, customerId]);
    const { n } = await one(c, "SELECT count(*)::int AS n FROM addresses WHERE store_id=$1 AND customer_id=$2", [storeId, customerId]);
    if (!input.id && n >= 20) fail("VALIDATION_ERROR", "You can save at most 20 addresses");
    const makeDefault = input.isDefault ?? (!input.id && n === 0);
    if (makeDefault) await c.query("UPDATE addresses SET is_default=false WHERE store_id=$1 AND customer_id=$2", [storeId, customerId]);
    const id = input.id ?? newId("adr");
    const res = input.id
      ? await c.query("UPDATE addresses SET address=$4, is_default=(is_default OR $5) WHERE store_id=$1 AND customer_id=$2 AND id=$3", [
          storeId,
          customerId,
          id,
          input.address,
          makeDefault,
        ])
      : await c.query("INSERT INTO addresses (store_id,customer_id,id,address,is_default) VALUES ($1,$2,$3,$4,$5)", [
          storeId,
          customerId,
          id,
          input.address,
          makeDefault,
        ]);
    if (!res.rowCount) fail("NOT_FOUND", "Address not found");
    return one(c, `${ADDRESS} WHERE id=$1`, [id]);
  });
}
export async function deleteAddress(pool: Pool, storeId: string, customerId: string, id: string) {
  const res = await pool.query("DELETE FROM addresses WHERE store_id=$1 AND customer_id=$2 AND id=$3", [storeId, customerId, id]);
  if (!res.rowCount) fail("NOT_FOUND", "Address not found");
}

export async function listCustomers(q: Q, storeId: string, f: { search?: string; limit: number; offset: number }) {
  return many(
    q,
    `SELECT c.id, c.email, c.name, c.email_verified_at IS NOT NULL AS "emailVerified", c.disabled_at IS NOT NULL AS disabled, c.tax_exempt AS "taxExempt", c.created_at AS "createdAt", count(o.id)::int AS orders
    FROM customers c LEFT JOIN orders o ON o.store_id=c.store_id AND o.customer_id=c.id
    WHERE c.store_id=$1 AND ($2::text IS NULL OR c.email ILIKE $2 OR c.name ILIKE $2) GROUP BY c.store_id, c.id ORDER BY c.created_at DESC, c.id LIMIT $3 OFFSET $4`,
    [storeId, f.search ? `%${f.search.replace(/[\\%_]/g, "\\$&")}%` : null, f.limit, f.offset],
  );
}
export async function getCustomer(q: Q, storeId: string, id: string) {
  const row = await one(
    q,
    `SELECT c.id, c.email, c.name, c.email_verified_at IS NOT NULL AS "emailVerified", c.disabled_at IS NOT NULL AS disabled, c.tax_exempt AS "taxExempt", c.metadata, c.created_at AS "createdAt",
      (SELECT count(*)::int FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id) AS orders,
      (SELECT COALESCE(sum(o.total),0)::bigint FROM orders o WHERE o.store_id=c.store_id AND o.customer_id=c.id) - (SELECT COALESCE(sum(r.amount),0)::bigint FROM refunds r JOIN payments p ON p.id=r.payment_id JOIN orders o ON o.id=p.order_id
        WHERE o.store_id=c.store_id AND o.customer_id=c.id AND r.status='succeeded') AS "totalSpent" FROM customers c WHERE c.store_id=$1 AND c.id=$2`,
    [storeId, id],
  );
  if (!row) fail("NOT_FOUND", "Customer not found");
  return { ...row, addresses: await listAddresses(q, storeId, id) };
}
/** Blocking an account signs it out everywhere. Orders that were already placed are not touched. */
export async function updateCustomer(
  pool: Pool,
  storeId: string,
  id: string,
  patch: { name?: string; disabled?: boolean; taxExempt?: boolean; metadata?: Record<string, string> },
  actor: string,
) {
  await tx(pool, async (c) => {
    const row = await one(
      c,
      `UPDATE customers SET name=COALESCE($3,name), tax_exempt=COALESCE($4,tax_exempt), metadata=COALESCE($5,metadata),
      disabled_at=CASE WHEN $6::boolean IS NULL THEN disabled_at WHEN $6 THEN COALESCE(disabled_at,now()) END WHERE store_id=$1 AND id=$2 RETURNING *`,
      [storeId, id, patch.name ?? null, patch.taxExempt ?? null, patch.metadata ?? null, patch.disabled ?? null],
    );
    if (!row) fail("NOT_FOUND", "Customer not found");
    if (patch.disabled) await c.query("DELETE FROM sessions WHERE store_id=$1 AND customer_id=$2", [storeId, id]);
    await audit(c, storeId, actor, "customer.updated", id, {
      fields: Object.keys(patch),
      disabled: patch.disabled,
      taxExempt: patch.taxExempt,
    });
    await emit(c, storeId, "customer.updated", { customer: publicCustomer(row) });
  });
  return getCustomer(pool, storeId, id);
}
