import { createAdminUser, createStore, deliverDue, type EmailMessage } from "@xevnox/commerce-server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type Env, pool, setup } from "./helpers.js";

const sent: EmailMessage[] = [];
let broken = false;
const provider = {
  async send(m: EmailMessage) {
    if (broken) throw new Error("The mail server is away");
    sent.push(m);
  },
};
let env: Env;
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  env = await setup({ email: provider, publicUrl: "https://api.example.com/" });
  await createAdminUser(pool, env.keys.storeId, "owner@example.com", "the-old-password");
});
afterAll(() => env.teardown());
const post = (path: string, body: object, headers = {}) => env.raw("POST", `/v1/admin${path}`, headers, body);
const login = (password: string) => post("/login", { email: "owner@example.com", password });
const link = () => /https:\/\/api\.example\.com\/admin#reset\/([\w-]+)/.exec(sent.at(-1)!.text)![1]!;

it("a forgotten password is changed with the link from the email, once, and every session ends", async () => {
  const session = { "x-admin-token": (await login("the-old-password")).body.token };
  const known = await post("/password-reset", { email: "Owner@example.com" });
  expect(await post("/password-reset", { email: "nobody@example.com" })).toEqual(known); // Nobody learns which logins exist.
  await deliverDue(pool, provider);
  expect(sent).toHaveLength(1);
  const token = link();
  expect((await post("/password-reset/confirm", { token, password: "short" })).status).toBe(400);
  expect((await post("/password-reset/confirm", { token: `${token}x`, password: "a-brand-new-password" })).status).toBe(400);
  expect((await login("the-old-password")).status).toBe(200); // Asking alone changes nothing.
  expect((await post("/password-reset/confirm", { token, password: "a-brand-new-password" })).status).toBe(200);
  expect((await post("/password-reset/confirm", { token, password: "somebody-elses-password" })).status).toBe(400);
  expect((await login("the-old-password")).status).toBe(401);
  expect((await env.raw("GET", "/v1/admin/me", session)).status).toBe(401);
  expect((await login("a-brand-new-password")).status).toBe(200);
  expect((await pool.query("SELECT token_hash FROM admin_reset_tokens WHERE token_hash=$1", [token])).rows).toEqual([]); // Only the hash was ever stored.
});
it("the link ends after an hour, and only five are sent in that time", async () => {
  await post("/password-reset", { email: "owner@example.com" });
  await deliverDue(pool, provider);
  await pool.query("UPDATE admin_reset_tokens SET expires_at=now()");
  expect((await post("/password-reset/confirm", { token: link(), password: "another-new-password" })).status).toBe(400);
  const answers = await Promise.all(
    [1, 2, 3, 4, 5].map(async () => (await post("/password-reset", { email: "owner@example.com" })).status),
  );
  expect(answers.filter((s) => s === 429).length).toBeGreaterThanOrEqual(2);
});
it("two-step sign-in is not switched off by a new password", async () => {
  await pool.query("UPDATE admin_users SET totp_secret='JBSWY3DPEHPK3PXP', totp_enabled_at=now() WHERE email='owner@example.com'");
  await pool.query("DELETE FROM rate_limits");
  await post("/password-reset", { email: "owner@example.com" });
  await deliverDue(pool, provider);
  expect((await post("/password-reset/confirm", { token: link(), password: "only-the-mailbox" })).status).toBe(200);
  expect((await login("only-the-mailbox")).body.error.code).toBe("MFA_REQUIRED");
});
it("the store sees what was sent and what failed, without the text, and nothing of other stores", async () => {
  const other = await createStore(pool, "Other");
  await pool.query("INSERT INTO emails (store_id,recipient,template,data,dedupe_key) VALUES ($1,'x@other.example','low_stock','{}','x')", [
    other.storeId,
  ]);
  await pool.query("UPDATE emails SET next_attempt_at='infinity' WHERE store_id=$1", [other.storeId]);
  broken = true;
  await env.shop().auth.register({ email: "new@example.com", password: "a-long-password", name: "New" });
  await deliverDue(pool, provider);
  const list = await env.admin.emails.list();
  expect(list[0]).toMatchObject({
    recipient: "new@example.com",
    template: "verify_email",
    status: "queued",
    attempts: 1,
    lastError: "The mail server is away",
  });
  expect(list.at(-1)).toMatchObject({ template: "staff_password_reset", status: "sent", lastError: null });
  expect(list.every((e) => e.recipient !== "x@other.example")).toBe(true);
  expect(JSON.stringify(list)).not.toMatch(/token|data/);
  expect(await env.admin.emails.list({ status: "sent", search: "NEW@" })).toEqual([]);
});
