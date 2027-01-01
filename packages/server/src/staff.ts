import { z } from "zod";
import { audit, many, newId, newToken, one, type Pool, type Q, sha256, tx } from "./db.js";
import { fail } from "./errors.js";
import { CONFIRMED_MINUTES, codesLeft, PRIVILEGED, removeMfa, useCode } from "./mfa.js";
import { checkPassword, hashPassword } from "./passwords.js";
import { assertRoom } from "./platform.js";

/** Roles that always exist. A store can add its own, see saveRole(). */
export const ROLES = ["owner", "manager", "support"] as const;
export type Role = (typeof ROLES)[number];
export const PERMISSION_LIST = [
  "catalog:read",
  "catalog:write",
  "orders:read",
  "orders:fulfil",
  "orders:cancel",
  "returns:write",
  "payments:read",
  "payments:write",
  "refunds:write",
  "gift_cards:read",
  "gift_cards:write",
  "customers:read",
  "customers:write",
  "reviews:write",
  "discounts:write",
  "analytics:read",
  "settings:write",
  "plugins:write",
  "webhooks:write",
  "staff:write",
  "keys:write",
  "audit:read",
] as const;
export type Permission = (typeof PERMISSION_LIST)[number];

const support: Permission[] = [
  "catalog:read",
  "orders:read",
  "orders:fulfil",
  "returns:write",
  "payments:read",
  "gift_cards:read",
  "customers:read",
  "reviews:write",
];
const manager: Permission[] = [
  ...support,
  "catalog:write",
  "orders:cancel",
  "payments:write",
  "refunds:write",
  "gift_cards:write",
  "customers:write",
  "discounts:write",
  "analytics:read",
];
const owner: Permission[] = [...PERMISSION_LIST];
export const PERMISSIONS: Record<Role | "secret_key", readonly Permission[]> = {
  owner,
  manager,
  support,
  // A leaked server key must not be able to create staff accounts or mint more keys.
  secret_key: owner.filter((p) => p !== "staff:write" && p !== "keys:write"),
};
export const can = (role: Role | "secret_key", permission: Permission): boolean => PERMISSIONS[role].includes(permission);
const isBuiltIn = (role: string): role is Role => (ROLES as readonly string[]).includes(role);

// ---- Roles ----
/** Undefined when the store has no such role. */
export async function rolePermissions(q: Q, storeId: string, role: string): Promise<readonly Permission[] | undefined> {
  if (isBuiltIn(role)) return PERMISSIONS[role];
  return (await one(q, "SELECT permissions FROM staff_roles WHERE store_id=$1 AND name=$2", [storeId, role]))?.permissions;
}
export const roleInput = z
  .object({
    name: z
      .string()
      .regex(/^[a-z][a-z0-9-]{1,39}$/, "Use lowercase letters, digits and dashes")
      .refine((n) => !isBuiltIn(n) && n !== "secret_key", "This name is taken"),
    permissions: z.array(z.enum(PERMISSION_LIST)).min(1),
  })
  .strict();
export async function listRoles(q: Q, storeId: string) {
  const own = await many(
    q,
    "SELECT name, permissions, (SELECT count(*)::int FROM admin_users u WHERE u.store_id=r.store_id AND u.role=r.name) AS members FROM staff_roles r WHERE store_id=$1 ORDER BY name",
    [storeId],
  );
  return [
    ...ROLES.map((name) => ({ name: name as string, permissions: PERMISSIONS[name], builtIn: true })),
    ...own.map((r) => ({ ...r, builtIn: false })),
  ];
}
/** Nobody can hand out a right they do not have themselves. Without this, "may manage staff" would mean "may become owner". */
export function assertCovers(actor: readonly Permission[], needed: readonly Permission[]) {
  const missing = needed.filter((p) => !actor.includes(p));
  if (missing.length) fail("FORBIDDEN", `You cannot grant rights you do not have: ${missing.join(", ")}`);
}
export async function saveRole(
  pool: Pool,
  storeId: string,
  input: z.infer<typeof roleInput>,
  actor: { name: string; permissions: readonly Permission[] },
) {
  await tx(pool, async (c) => {
    const before = await one(c, "SELECT permissions FROM staff_roles WHERE store_id=$1 AND name=$2 FOR UPDATE", [storeId, input.name]);
    assertCovers(actor.permissions, [...input.permissions, ...(before?.permissions ?? [])]);
    await c.query(
      "INSERT INTO staff_roles (store_id,name,permissions) VALUES ($1,$2,$3) ON CONFLICT (store_id,name) DO UPDATE SET permissions=EXCLUDED.permissions",
      [storeId, input.name, [...new Set(input.permissions)]],
    );
    await audit(c, storeId, actor.name, before ? "role.updated" : "role.created", input.name, {
      permissions: input.permissions,
      before: before?.permissions,
    });
  });
}
export async function deleteRole(pool: Pool, storeId: string, name: string, actor: string) {
  await tx(pool, async (c) => {
    if (await one(c, "SELECT 1 FROM admin_users WHERE store_id=$1 AND role=$2", [storeId, name]))
      fail("CONFLICT", "Give the people with this role another one first");
    const res = await c.query("DELETE FROM staff_roles WHERE store_id=$1 AND name=$2", [storeId, name]);
    if (!res.rowCount) fail("NOT_FOUND", "Role not found");
    await audit(c, storeId, actor, "role.deleted", name);
  });
}

// ---- People ----
export function assertPassword(password: string) {
  if (password.length < 12) fail("VALIDATION_ERROR", "Staff passwords need at least 12 characters");
}
export async function createAdminUser(
  pool: Pool,
  storeId: string,
  email: string,
  password: string,
  role = "owner",
  actor: string | { name: string; permissions: readonly Permission[] } = "system",
) {
  assertPassword(password);
  const needed = (await rolePermissions(pool, storeId, role)) ?? fail("VALIDATION_ERROR", `There is no role "${role}"`);
  if (typeof actor === "object") assertCovers(actor.permissions, needed);
  const passwordHash = await hashPassword(password);
  return tx(pool, async (c) => {
    await assertRoom(c, storeId, "staff");
    return insertAdmin(c, { storeId, email, passwordHash, role, actor: typeof actor === "object" ? actor.name : actor });
  });
}
export async function insertAdmin(c: Q, a: { storeId: string; email: string; passwordHash: string; role: string; actor: string }) {
  const id = newId("adm");
  const email = a.email.toLowerCase();
  await c.query("INSERT INTO admin_users (id,store_id,email,password_hash,role) VALUES ($1,$2,$3,$4,$5)", [
    id,
    a.storeId,
    email,
    a.passwordHash,
    a.role,
  ]);
  await audit(c, a.storeId, a.actor, "staff.created", id, { email, role: a.role });
  return id;
}
/** Runs before a code is compared, and counts the attempt. */
type BeforeCode = (adminId: string) => Promise<{ clear(): Promise<void> }>;
async function secondFactor(pool: Pool, row: any, code: string | undefined, beforeCode: BeforeCode) {
  if (!row.totp_enabled_at) return;
  if (!code) fail("MFA_REQUIRED", "Enter the code from your authenticator app, or a recovery code");
  const attempts = await beforeCode(row.id);
  if (!(await useCode(pool, row, code))) {
    await audit(pool, row.store_id, row.email, "staff.code_refused", row.id);
    fail("UNAUTHORIZED", "This code is not right or was used already. Wait for the next one.");
  }
  await attempts.clear();
}
export async function adminLogin(pool: Pool, email: string, password: string, code: string | undefined, beforeCode: BeforeCode) {
  const row = await one(pool, "SELECT * FROM admin_users WHERE email=$1", [email.toLowerCase()]);
  const { ok, stronger } = await checkPassword(password, row?.password_hash);
  if (!row || !ok) fail("UNAUTHORIZED", "Invalid email or password");
  if (stronger)
    await pool.query("UPDATE admin_users SET password_hash=$2 WHERE id=$1 AND password_hash=$3", [row.id, stronger, row.password_hash]);
  await secondFactor(pool, row, code, beforeCode);
  const token = newToken();
  // "mfa" says what this sign-in has shown. Should two-step sign-in be switched on in this very moment, the session is worth nothing.
  await pool.query(
    "INSERT INTO admin_sessions (token_hash,store_id,admin_id,expires_at,mfa) VALUES ($1,$2,$3, now() + interval '8 hours', $4)",
    [sha256(token), row.store_id, row.id, !!row.totp_enabled_at],
  );
  await audit(pool, row.store_id, row.email, "staff.login", row.id);
  return { token };
}
export interface StaffSession {
  storeId: string;
  id: string;
  email: string;
  role: string;
  permissions: readonly Permission[];
  mfa: boolean;
  /** Password, and code where there is one, were typed within the last minutes. */
  confirmed: boolean;
}
export const needsMfa = (permissions: readonly Permission[]) => permissions.some((p) => PRIVILEGED.includes(p));
export function assertConfirmed(s: { confirmed: boolean }) {
  if (!s.confirmed) fail("REAUTH_REQUIRED", "Please confirm with your password that it is you");
}
/** Proves again who is sitting there. A stolen session alone can then not move money or hand out rights. */
export async function confirmStaff(
  pool: Pool,
  s: StaffSession,
  token: string,
  password: string,
  code: string | undefined,
  beforeCode: BeforeCode,
) {
  const row = await one(pool, "SELECT * FROM admin_users WHERE id=$1", [s.id]);
  if (!(await checkPassword(password, row.password_hash)).ok) fail("FORBIDDEN", "Password is incorrect");
  await secondFactor(pool, row, code, beforeCode);
  await pool.query("UPDATE admin_sessions SET confirmed_at=now() WHERE token_hash=$1", [sha256(token)]);
}
export const mfaState = async (q: Q, s: StaffSession, required: boolean) => ({
  enabled: s.mfa,
  required: required && needsMfa(s.permissions),
  recoveryCodesLeft: s.mfa ? await codesLeft(q, s.id) : 0,
});
export async function disableMfa(pool: Pool, s: StaffSession, required: boolean) {
  if (required && needsMfa(s.permissions))
    fail("FORBIDDEN", "Your rights need two-step sign-in. You can change to another device instead.");
  await tx(pool, (c) => removeMfa(c, s.storeId, s.id, s.email));
}
/** For a colleague whose phone is gone. Only somebody with at least the same rights can do it, and not for themselves. */
export async function resetMfa(pool: Pool, storeId: string, id: string, actor: { name: string; permissions: readonly Permission[] }) {
  await tx(pool, async (c) => {
    const target =
      (await one(c, "SELECT email, role FROM admin_users WHERE store_id=$1 AND id=$2 FOR UPDATE", [storeId, id])) ??
      fail("NOT_FOUND", "Staff member not found");
    if (target.email === actor.name) fail("FORBIDDEN", "Use your own account page for this");
    assertCovers(actor.permissions, (await rolePermissions(c, storeId, target.role)) ?? []);
    await removeMfa(c, storeId, id, actor.name);
  });
}
/** From the command line, for the only owner. Whoever can do this can also write to the database. */
export async function resetMfaByEmail(pool: Pool, email: string) {
  await tx(pool, async (c) => {
    const row =
      (await one(c, "SELECT id, store_id FROM admin_users WHERE email=$1 FOR UPDATE", [email.toLowerCase()])) ??
      fail("NOT_FOUND", "There is no staff login with this email");
    await removeMfa(c, row.store_id, row.id, "system");
  });
}
export async function staffSession(q: Q, token: string): Promise<StaffSession> {
  const row = await one(
    q,
    `SELECT u.store_id AS "storeId", u.id, u.email, u.role, r.permissions, u.totp_enabled_at IS NOT NULL AS mfa,
    s.confirmed_at > now() - interval '${CONFIRMED_MINUTES} minutes' AS confirmed FROM admin_sessions s JOIN admin_users u ON u.store_id=s.store_id AND u.id=s.admin_id
    LEFT JOIN staff_roles r ON r.store_id=u.store_id AND r.name=u.role WHERE s.token_hash=$1 AND s.expires_at > now() AND (s.mfa OR u.totp_enabled_at IS NULL)`,
    [sha256(token)],
  );
  if (!row) fail("UNAUTHORIZED", "Session is invalid or expired");
  const role = row.role as string;
  return { ...row, permissions: isBuiltIn(role) ? PERMISSIONS[role] : (row.permissions ?? []) };
}
export async function changeStaffPassword(pool: Pool, s: StaffSession, token: string, current: string, next: string) {
  assertPassword(next);
  const row = await one(pool, "SELECT password_hash FROM admin_users WHERE id=$1", [s.id]);
  if (!(await checkPassword(current, row.password_hash)).ok) fail("FORBIDDEN", "Current password is incorrect");
  const passwordHash = await hashPassword(next);
  await tx(pool, async (c) => {
    await c.query("UPDATE admin_users SET password_hash=$2 WHERE id=$1", [s.id, passwordHash]);
    await c.query("DELETE FROM admin_sessions WHERE admin_id=$1 AND token_hash<>$2", [s.id, sha256(token)]);
    await audit(c, s.storeId, s.email, "staff.password_changed", s.id);
  });
}
export const listStaff = (q: Q, storeId: string) =>
  many(
    q,
    `SELECT id, email, role, totp_enabled_at IS NOT NULL AS mfa, created_at AS "createdAt" FROM admin_users WHERE store_id=$1 ORDER BY created_at`,
    [storeId],
  );

/** role null removes the person. Either way they are signed out at once, and a store always keeps one owner. */
export async function changeStaff(
  pool: Pool,
  storeId: string,
  id: string,
  role: string | null,
  actor: { name: string; permissions: readonly Permission[] },
) {
  await tx(pool, async (c) => {
    // Locking every row of the store stops two owners from demoting each other at the same moment.
    const all = await many(c, "SELECT id, role FROM admin_users WHERE store_id=$1 ORDER BY id FOR UPDATE", [storeId]);
    const target = all.find((u) => u.id === id) ?? fail("NOT_FOUND", "Staff member not found");
    const next = role ? ((await rolePermissions(c, storeId, role)) ?? fail("VALIDATION_ERROR", `There is no role "${role}"`)) : [];
    assertCovers(actor.permissions, [...next, ...((await rolePermissions(c, storeId, target.role)) ?? [])]);
    if (target.role === "owner" && role !== "owner" && all.filter((u) => u.role === "owner").length === 1)
      fail("CONFLICT", "A store needs at least one owner");
    if (role) await c.query("UPDATE admin_users SET role=$2 WHERE id=$1", [id, role]);
    else await c.query("DELETE FROM admin_users WHERE id=$1", [id]);
    await c.query("DELETE FROM admin_sessions WHERE admin_id=$1", [id]);
    await audit(c, storeId, actor.name, role ? "staff.role_changed" : "staff.removed", id, role ? { from: target.role, to: role } : {});
  });
}
