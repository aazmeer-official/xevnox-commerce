import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type pg from "pg";
import { renderSVG } from "uqr";
import { audit, one, type Pool, type Q, sha256, tx } from "./db.js";
import { fail } from "./errors.js";
import type { Permission } from "./staff.js";

/** Whoever has one of these can move money, hand out rights or open a way around the sign-in. */
export const PRIVILEGED: readonly Permission[] = [
  "orders:cancel",
  "payments:write",
  "refunds:write",
  "gift_cards:write",
  "settings:write",
  "plugins:write",
  "webhooks:write",
  "staff:write",
  "keys:write",
];
/** Changes with these rights also need a recent proof of who is there. Settings decide field by field, so they are not in the list. */
export const SENSITIVE: readonly Permission[] = PRIVILEGED.filter((p) => p !== "settings:write");
/** How long a password and code, once typed, are good for sensitive changes. */
export const CONFIRMED_MINUTES = 15;

// ---- Codes of authenticator apps: RFC 6238 with the settings that all apps support ----
const STEP_SECONDS = 30;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(bytes: Uint8Array): string {
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? []).map((five) => BASE32[Number.parseInt(five.padEnd(5, "0"), 2)]).join("");
}
function unbase32(text: string): Buffer {
  const bits = [...text].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
}
export function totp(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", unbase32(secret)).update(counter).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export const currentStep = (now = Date.now()): number => Math.floor(now / 1000 / STEP_SECONDS);
/** One step to either side, for clocks that are half a minute off. Every step is compared, so the time taken tells nothing. */
function matchingStep(secret: string, code: string): number | null {
  const now = currentStep();
  let found: number | null = null;
  for (const step of [now - 1, now, now + 1]) if (timingSafeEqual(Buffer.from(totp(secret, step)), Buffer.from(code))) found = step;
  return found;
}

// ---- Recovery codes: 80 random bits each, so a plain hash is enough and a slow one would add nothing ----
const RECOVERY_CODES = 10;
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z2-7]/g, "");
async function newRecoveryCodes(c: Q, storeId: string, adminId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODES }, () => base32(randomBytes(10)).match(/.{4}/g)!.join("-"));
  await c.query("DELETE FROM admin_recovery_codes WHERE admin_id=$1", [adminId]);
  await c.query("INSERT INTO admin_recovery_codes (store_id,admin_id,code_hash) SELECT $1,$2,unnest($3::text[])", [
    storeId,
    adminId,
    codes.map((code) => sha256(plain(code))),
  ]);
  return codes;
}

/**
 * Uses up a code from the app or a recovery code. Both are taken by one conditional UPDATE, so of two requests with the same code
 * only one can succeed, also when they arrive at the same moment.
 */
export async function useCode(c: Q, admin: { id: string; store_id: string; email: string; totp_secret: string | null }, code: string) {
  const typed = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(typed)) {
    const step = admin.totp_secret ? matchingStep(admin.totp_secret, typed) : null;
    if (step === null) return false;
    const res = await c.query("UPDATE admin_users SET totp_last_step=$2 WHERE id=$1 AND totp_last_step < $2 AND totp_secret=$3", [
      admin.id,
      step,
      admin.totp_secret,
    ]);
    return res.rowCount === 1;
  }
  const res = await c.query("UPDATE admin_recovery_codes SET used_at=now() WHERE admin_id=$1 AND code_hash=$2 AND used_at IS NULL", [
    admin.id,
    sha256(plain(typed)),
  ]);
  if (res.rowCount !== 1) return false;
  await audit(c, admin.store_id, admin.email, "staff.recovery_code_used", admin.id, { left: await codesLeft(c, admin.id) });
  return true;
}
export const codesLeft = async (q: Q, adminId: string): Promise<number> =>
  (await one(q, "SELECT count(*)::int AS n FROM admin_recovery_codes WHERE admin_id=$1 AND used_at IS NULL", [adminId]))!.n;

// ---- Setting it up ----
export async function startSetup(pool: Pool, me: { id: string; email: string }, issuer: string) {
  const secret = base32(randomBytes(20));
  await pool.query("UPDATE admin_users SET totp_pending=$2 WHERE id=$1", [me.id, secret]);
  const name = (s: string) => encodeURIComponent(s.replaceAll(":", " "));
  const uri = `otpauth://totp/${name(issuer)}:${name(me.email)}?secret=${secret}&issuer=${name(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
  return { secret, uri, qr: renderSVG(uri, { ecc: "M", border: 2 }) };
}
/** Only a code from the app switches it on, so nobody is locked out by a QR code that was never scanned. Other devices are signed out. */
export async function finishSetup(pool: Pool, me: { id: string; storeId: string; email: string }, token: string, code: string) {
  return tx(pool, async (c) => {
    const row = (await one(c, "SELECT totp_pending, totp_enabled_at FROM admin_users WHERE id=$1 FOR UPDATE", [me.id]))!;
    if (!row.totp_pending) fail("CONFLICT", "Start the setup first");
    const typed = code.replace(/\s/g, "");
    const step = /^\d{6}$/.test(typed) ? matchingStep(row.totp_pending, typed) : null;
    if (step === null) fail("VALIDATION_ERROR", "This code is not right. Check that the clock of your phone is set automatically.");
    await c.query(
      "UPDATE admin_users SET totp_secret=totp_pending, totp_pending=NULL, totp_enabled_at=now(), totp_last_step=$2 WHERE id=$1",
      [me.id, step],
    );
    await c.query("DELETE FROM admin_sessions WHERE admin_id=$1 AND token_hash<>$2", [me.id, sha256(token)]);
    await c.query("UPDATE admin_sessions SET mfa=true, confirmed_at=now() WHERE token_hash=$1", [sha256(token)]);
    await audit(c, me.storeId, me.email, row.totp_enabled_at ? "staff.mfa_replaced" : "staff.mfa_enabled", me.id);
    return { recoveryCodes: await newRecoveryCodes(c, me.storeId, me.id) };
  });
}
export const renewRecoveryCodes = (pool: Pool, me: { id: string; storeId: string; email: string }) =>
  tx(pool, async (c) => {
    if (!(await one(c, "SELECT 1 FROM admin_users WHERE id=$1 AND totp_enabled_at IS NOT NULL FOR UPDATE", [me.id])))
      fail("CONFLICT", "Two-step sign-in is not switched on");
    await audit(c, me.storeId, me.email, "staff.recovery_codes_renewed", me.id);
    return { recoveryCodes: await newRecoveryCodes(c, me.storeId, me.id) };
  });
/** For a lost phone, and for switching it off. Everybody who is signed in to the account is signed out. */
export async function removeMfa(c: pg.PoolClient, storeId: string, adminId: string, actor: string) {
  const res = await c.query(
    "UPDATE admin_users SET totp_secret=NULL, totp_pending=NULL, totp_enabled_at=NULL WHERE store_id=$1 AND id=$2 AND totp_enabled_at IS NOT NULL",
    [storeId, adminId],
  );
  if (!res.rowCount) fail("CONFLICT", "Two-step sign-in is not switched on");
  await c.query("DELETE FROM admin_recovery_codes WHERE admin_id=$1", [adminId]);
  await c.query("DELETE FROM admin_sessions WHERE admin_id=$1", [adminId]);
  await audit(c, storeId, actor, "staff.mfa_removed", adminId);
}
