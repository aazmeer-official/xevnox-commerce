import { DUMMY_HASH, hashPassword, verifyPassword } from "./customers.js";
import { audit, many, newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { fail } from "./errors.js";

export const ROLES = ["owner", "manager", "support"] as const;
export type Role = (typeof ROLES)[number];
export type Permission =
  | "catalog:read"
  | "catalog:write"
  | "orders:read"
  | "orders:fulfil"
  | "orders:cancel"
  | "refunds:write"
  | "customers:read"
  | "discounts:write"
  | "analytics:read"
  | "settings:write"
  | "webhooks:write"
  | "staff:write"
  | "keys:write"
  | "audit:read";

const support: Permission[] = ["catalog:read", "orders:read", "orders:fulfil", "customers:read"];
const manager: Permission[] = [...support, "catalog:write", "orders:cancel", "refunds:write", "discounts:write", "analytics:read"];
const owner: Permission[] = [...manager, "settings:write", "webhooks:write", "staff:write", "keys:write", "audit:read"];
export const PERMISSIONS: Record<Role | "secret_key", readonly Permission[]> = {
  owner,
  manager,
  support,
  // A leaked server key must not be able to create staff accounts or mint more keys.
  secret_key: owner.filter((p) => p !== "staff:write" && p !== "keys:write"),
};
export const can = (role: Role | "secret_key", permission: Permission): boolean => PERMISSIONS[role].includes(permission);

function assertPassword(password: string) {
  if (password.length < 12) fail("VALIDATION_ERROR", "Staff passwords need at least 12 characters");
}

export async function createAdminUser(
  pool: Pool,
  storeId: string,
  email: string,
  password: string,
  role: Role = "owner",
  actor = "system",
) {
  assertPassword(password);
  const id = newId("adm");
  const passwordHash = await hashPassword(password);
  await tx(pool, async (c) => {
    await c.query("INSERT INTO admin_users (id,store_id,email,password_hash,role) VALUES ($1,$2,$3,$4,$5)", [
      id,
      storeId,
      email.toLowerCase(),
      passwordHash,
      role,
    ]);
    await audit(c, storeId, actor, "staff.created", id, { email: email.toLowerCase(), role });
  });
  return id;
}
export async function adminLogin(pool: Pool, email: string, password: string) {
  const row = await one(pool, "SELECT * FROM admin_users WHERE email=$1", [email.toLowerCase()]);
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) fail("UNAUTHORIZED", "Invalid email or password");
  const token = newToken();
  await pool.query("INSERT INTO admin_sessions VALUES ($1,$2,$3, now() + interval '8 hours')", [sha256(token), row.store_id, row.id]);
  await audit(pool, row.store_id, row.email, "staff.login", row.id);
  return { token };
}
export interface StaffSession {
  storeId: string;
  id: string;
  email: string;
  role: Role;
}
export async function staffSession(q: Q, token: string): Promise<StaffSession> {
  const row = await one(
    q,
    `SELECT u.store_id AS "storeId", u.id, u.email, u.role FROM admin_sessions s JOIN admin_users u ON u.store_id=s.store_id AND u.id=s.admin_id
    WHERE s.token_hash=$1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  return (row as StaffSession | undefined) ?? fail("UNAUTHORIZED", "Session is invalid or expired");
}
export async function changeStaffPassword(pool: Pool, s: StaffSession, token: string, current: string, next: string) {
  assertPassword(next);
  const row = await one(pool, "SELECT password_hash FROM admin_users WHERE id=$1", [s.id]);
  if (!(await verifyPassword(current, row.password_hash))) fail("FORBIDDEN", "Current password is incorrect");
  const passwordHash = await hashPassword(next);
  await tx(pool, async (c) => {
    await c.query("UPDATE admin_users SET password_hash=$2 WHERE id=$1", [s.id, passwordHash]);
    await c.query("DELETE FROM admin_sessions WHERE admin_id=$1 AND token_hash<>$2", [s.id, sha256(token)]);
    await audit(c, s.storeId, s.email, "staff.password_changed", s.id);
  });
}
export const listStaff = (q: Q, storeId: string) =>
  many(q, `SELECT id, email, role, created_at AS "createdAt" FROM admin_users WHERE store_id=$1 ORDER BY created_at`, [storeId]);

/** role null removes the person. Either way they are signed out at once, and a store always keeps one owner. */
export async function changeStaff(pool: Pool, storeId: string, id: string, role: Role | null, actor: string) {
  await tx(pool, async (c) => {
    // Locking every row of the store stops two owners from demoting each other at the same moment.
    const all = await many(c, "SELECT id, role FROM admin_users WHERE store_id=$1 ORDER BY id FOR UPDATE", [storeId]);
    const target = all.find((u) => u.id === id) ?? fail("NOT_FOUND", "Staff member not found");
    if (target.role === "owner" && role !== "owner" && all.filter((u) => u.role === "owner").length === 1)
      fail("CONFLICT", "A store needs at least one owner");
    if (role) await c.query("UPDATE admin_users SET role=$2 WHERE id=$1", [id, role]);
    else await c.query("DELETE FROM admin_users WHERE id=$1", [id]);
    await c.query("DELETE FROM admin_sessions WHERE admin_id=$1", [id]);
    await audit(c, storeId, actor, role ? "staff.role_changed" : "staff.removed", id, role ? { from: target.role, to: role } : {});
  });
}
