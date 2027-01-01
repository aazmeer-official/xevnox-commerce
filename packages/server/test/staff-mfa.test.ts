import { createAdminUser, PERMISSION_LIST } from "@xevnox/commerce-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { currentStep, totp } from "../dist/mfa.js";
import { resetMfaByEmail } from "../dist/staff.js";
import { type Env, pool, setup } from "./helpers.js";

/** F-05 of the audit: staff whose rights reach far sign in with a second step. Runs with the rules of a live server. */
const PASSWORD = "a-long-test-password";
let env: Env;
let now = Date.now();
const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  env = await setup({ staffMfa: "required" });
});
beforeEach(async () => {
  await pool.query("DELETE FROM rate_limits");
});
afterAll(() => env.teardown());

const login = (email: string, more: object = {}) => env.raw("POST", "/v1/admin/login", {}, { email, password: PASSWORD, ...more });
const as = (token: string) => (method: string, path: string, body?: object) =>
  env.raw(method, `/v1/admin${path}`, { "x-admin-token": token, "idempotency-key": `k${Math.random()}` }, body);
/** The app shows a new code only every 30 seconds. Instead of waiting, the last accepted one is forgotten. */
const code = async (secret: string, offset = 0) => {
  await pool.query("UPDATE admin_users SET totp_last_step=0");
  now = Date.now();
  return totp(secret, currentStep(now) + offset);
};
let n = 0;
async function person(role = "owner") {
  const email = `${role}${++n}@example.com`;
  const id = await createAdminUser(pool, env.keys.storeId, email, PASSWORD, role);
  const { token } = (await login(email)).body;
  return { email, id, token: token as string, call: as(token) };
}
async function enrolled(role = "owner") {
  const p = await person(role);
  const { secret } = (await p.call("POST", "/me/mfa/setup", {})).body;
  const done = await p.call("POST", "/me/mfa/enable", { code: await code(secret) });
  expect(done.status).toBe(200);
  return { ...p, secret: secret as string, recovery: done.body.recoveryCodes as string[] };
}
const audit = async (action: string, id: string) =>
  (await rows("SELECT count(*)::int AS n FROM audit_logs WHERE action=$1 AND target=$2", [action, id]))[0].n;

describe("codes", () => {
  it("are those of RFC 6238", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890" in the RFC's examples, which show eight digits.
    for (const [time, eight] of [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1111111111, "14050471"],
      [1234567890, "89005924"],
      [2000000000, "69279037"],
      [20000000000, "65353130"],
    ] as const)
      expect(totp(secret, currentStep(time * 1000))).toBe(eight.slice(2));
  });
});

describe("enrolment", () => {
  it("is asked of everybody who can move money or hand out rights, and nothing else works before", async () => {
    for (const role of ["owner", "manager"]) {
      const { call } = await person(role);
      expect((await call("GET", "/me")).body.mfa).toEqual({ enabled: false, required: true, recoveryCodesLeft: 0 });
      for (const path of ["/orders", "/customers", "/staff", "/api-keys"])
        expect((await call("GET", path)).body.error.code).toBe("MFA_SETUP_REQUIRED");
      expect((await call("POST", "/api-keys", { kind: "secret", name: "x" })).body.error.code).toBe("MFA_SETUP_REQUIRED");
    }
    const { call } = await person("support");
    expect((await call("GET", "/me")).body.mfa.required).toBe(false);
    expect((await call("GET", "/orders")).status).toBe(200);
  });
  it("covers every own role with such a right", async () => {
    for (const permission of PERMISSION_LIST) {
      const name = `only-${permission.replace(/[:_]/g, "-")}`;
      await pool.query("INSERT INTO staff_roles (store_id,name,permissions) VALUES ($1,$2,$3)", [env.keys.storeId, name, [permission]]);
      const { mfa } = (await (await person(name)).call("GET", "/me")).body;
      const reaches = /^(orders:cancel|(payments|refunds|gift_cards|settings|plugins|webhooks|staff|keys):write)$/.test(permission);
      expect([permission, mfa.required]).toEqual([permission, reaches]);
    }
  });
  it("needs a code from the app, signs out other devices and shows recovery codes once", async () => {
    const p = await person();
    const other = (await login(p.email)).body.token;
    const { secret, uri, qr } = (await p.call("POST", "/me/mfa/setup", {})).body;
    expect(uri).toMatch(/^otpauth:\/\/totp\/Test%20Store:owner\d+%40example\.com\?secret=[A-Z2-7]{32}&issuer=Test%20Store&/);
    expect(qr).toContain("<svg");
    expect((await p.call("POST", "/me/mfa/enable", { code: "000000" })).status).toBe(400);
    expect((await login(p.email)).status).toBe(200); // Not switched on yet.
    const { recoveryCodes } = (await p.call("POST", "/me/mfa/enable", { code: await code(secret) })).body;
    expect(new Set(recoveryCodes).size).toBe(10);
    expect((await p.call("GET", "/orders")).status).toBe(200);
    expect((await as(other)("GET", "/me")).status).toBe(401);
    const stored = JSON.stringify(await rows("SELECT * FROM admin_recovery_codes"));
    for (const c of recoveryCodes) for (const form of [c, c.replaceAll("-", "")]) expect(stored).not.toContain(form);
    expect(await audit("staff.mfa_enabled", p.id)).toBe(1);
  });
  it("cannot be left out on a live server", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { buildApp } = await import("@xevnox/commerce-server");
    await expect(buildApp({ pool, staffMfa: "optional" })).rejects.toThrow("Optional two-step sign-in");
    vi.unstubAllEnvs();
  });
});

describe("signing in", () => {
  it("needs the password and a code, and a code works once, also for two at the same moment", async () => {
    const p = await enrolled();
    expect((await login(p.email)).body.error.code).toBe("MFA_REQUIRED");
    expect((await env.raw("POST", "/v1/admin/login", {}, { email: p.email, password: "wrong", code: await code(p.secret) })).status).toBe(
      401,
    );
    const right = await code(p.secret);
    const both = await Promise.all([login(p.email, { code: right }), login(p.email, { code: right }), login(p.email, { code: right })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401, 401]);
    expect((await login(p.email, { code: right })).status).toBe(401);
    expect(await audit("staff.code_refused", p.id)).toBeGreaterThan(0);
  });
  it("accepts a clock that is half a minute off, and no more", async () => {
    const p = await enrolled();
    for (const [offset, status] of [
      [-1, 200],
      [1, 200],
      [-3, 401],
      [3, 401],
    ] as const)
      expect((await login(p.email, { code: await code(p.secret, offset) })).status).toBe(status);
  });
  it("stops guessing after five tries, from whatever address, also with the right code", async () => {
    const p = await enrolled();
    const wrong = (await code(p.secret)) === "123456" ? "654321" : "123456";
    for (let i = 0; i < 5; i++) expect((await login(p.email, { code: wrong })).status).toBe(401);
    expect((await login(p.email, { code: await code(p.secret) })).status).toBe(429);
  });
  it("takes each recovery code once, however it is written", async () => {
    const p = await enrolled();
    const [first, second] = p.recovery;
    const both = await Promise.all([login(p.email, { code: first }), login(p.email, { code: first })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
    const { body } = await login(p.email, { code: second!.toLowerCase().replaceAll("-", " ") });
    expect((await as(body.token)("GET", "/me")).body.mfa.recoveryCodesLeft).toBe(8);
    expect(await audit("staff.recovery_code_used", p.id)).toBe(2);
    const renewed = (await as(body.token)("POST", "/me/mfa/recovery-codes", {})).body.recoveryCodes;
    expect((await login(p.email, { code: p.recovery[5] })).status).toBe(401);
    expect((await login(p.email, { code: renewed[5] })).status).toBe(200);
  });
  it("makes a session worthless that began without a code while it was being switched on", async () => {
    const p = await enrolled();
    await pool.query("UPDATE admin_sessions SET mfa=false WHERE admin_id=$1", [p.id]);
    expect((await p.call("GET", "/me")).status).toBe(401);
  });
});

describe("sensitive changes", () => {
  it("need the password and a code again after a while", async () => {
    const p = await enrolled();
    const key = () => p.call("POST", "/api-keys", { kind: "public", name: "x" });
    expect((await key()).status).toBe(200);
    await pool.query("UPDATE admin_sessions SET confirmed_at=now()-interval '16 minutes' WHERE admin_id=$1", [p.id]);
    const again = async (method: string, path: string, body: object) => (await p.call(method, path, body)).body.error?.code;
    expect(await again("POST", "/api-keys", { kind: "public", name: "x" })).toBe("REAUTH_REQUIRED");
    expect(await again("POST", "/orders/x/refunds", { amount: 1 })).toBe("REAUTH_REQUIRED");
    expect(await again("POST", "/staff", { email: "a@b.co", password: PASSWORD, role: "owner" })).toBe("REAUTH_REQUIRED");
    expect(await again("PATCH", "/settings", { bankTransfer: null })).toBe("REAUTH_REQUIRED");
    expect(await again("PATCH", "/settings", { alertEmail: "thief@example.com" })).toBe("REAUTH_REQUIRED");
    expect(await again("POST", "/me/mfa/setup", {})).toBe("REAUTH_REQUIRED");
    expect(await again("POST", "/me/mfa/recovery-codes", {})).toBe("REAUTH_REQUIRED");
    expect(await again("POST", "/me/password", { currentPassword: PASSWORD, newPassword: `${PASSWORD}2` })).toBe("REAUTH_REQUIRED");
    // Everyday work goes on.
    expect((await p.call("GET", "/api-keys")).status).toBe(200);
    expect((await p.call("PATCH", "/settings", { lowStockThreshold: 4 })).status).toBe(200);
    const confirm = (body: object) => p.call("POST", "/me/confirm", body);
    expect((await confirm({ password: "wrong", code: await code(p.secret) })).status).toBe(403);
    expect((await confirm({ password: PASSWORD })).body.error.code).toBe("MFA_REQUIRED");
    expect((await key()).status).toBe(403);
    expect((await confirm({ password: PASSWORD, code: await code(p.secret) })).status).toBe(200);
    expect((await key()).status).toBe(200);
  });
  it("do not ask server keys, which have no password", async () => {
    expect(await env.admin.discounts.list()).toEqual([]);
    await expect(env.admin.settings.update({ alertEmail: "a@example.com" })).resolves.toBeDefined();
  });
});

describe("a lost phone", () => {
  it("is reset by a colleague with the same rights, and by nobody else", async () => {
    const [boss, lost] = [await enrolled(), await enrolled()];
    await pool.query("INSERT INTO staff_roles (store_id,name,permissions) VALUES ($1,'hr','{staff:write}') ON CONFLICT DO NOTHING", [
      env.keys.storeId,
    ]);
    const hr = await enrolled("hr");
    const reset = (who: typeof boss, id: string) => who.call("POST", `/staff/${id}/mfa/reset`, {});
    expect((await reset(hr, lost.id)).status).toBe(403);
    expect((await reset(boss, boss.id)).status).toBe(403);
    expect((await env.raw("POST", `/v1/admin/staff/${lost.id}/mfa/reset`, { "x-api-key": env.keys.secretKey }, {})).status).toBe(403);
    expect((await reset(boss, lost.id)).status).toBe(200);
    expect((await lost.call("GET", "/me")).status).toBe(401);
    const { token } = (await login(lost.email)).body;
    expect((await as(token)("GET", "/orders")).body.error.code).toBe("MFA_SETUP_REQUIRED");
    expect((await login(lost.email, { code: lost.recovery[0] })).status).toBe(200); // Ignored: there is no second step any more.
    expect(await audit("staff.mfa_removed", lost.id)).toBe(1);
  });
  it("is reset from the command line for the only owner", async () => {
    const p = await enrolled();
    await resetMfaByEmail(pool, p.email.toUpperCase());
    expect((await p.call("GET", "/me")).status).toBe(401);
    expect(await rows("SELECT 1 FROM admin_recovery_codes WHERE admin_id=$1", [p.id])).toEqual([]);
    await expect(resetMfaByEmail(pool, "nobody@example.com")).rejects.toThrow("There is no staff login");
  });
});

describe("switching it off", () => {
  it("is only possible for those who do not need it, and signs them out", async () => {
    expect((await (await enrolled()).call("POST", "/me/mfa/disable", {})).status).toBe(403);
    const helper = await enrolled("support");
    expect((await helper.call("POST", "/me/mfa/disable", {})).status).toBe(200);
    expect((await helper.call("GET", "/me")).status).toBe(401);
    expect((await login(helper.email)).status).toBe(200);
  });
  it("is over when the role grows", async () => {
    const [boss, helper] = [await enrolled(), await person("support")];
    expect((await helper.call("GET", "/orders")).status).toBe(200);
    await boss.call("PATCH", `/staff/${helper.id}`, { role: "manager" });
    expect((await helper.call("GET", "/me")).status).toBe(401);
    expect((await as((await login(helper.email)).body.token)("GET", "/orders")).body.error.code).toBe("MFA_SETUP_REQUIRED");
  });
});
