import { createCommerce } from "@xevnox/commerce";
import { buildApp, createAdminUser, createPool, createStore, deliverDue, type EmailMessage, migrate } from "@xevnox/commerce-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const pool = createPool(process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test");
let server: Awaited<ReturnType<typeof buildApp>>;
let url: string;
let keys: Awaited<ReturnType<typeof createStore>>;
const sent: EmailMessage[] = [];
const mail = { send: async (m: EmailMessage) => void sent.push(m) };
const flush = async () => {
  while (await deliverDue(pool, mail));
};
const tokenFrom = (to: string, subject: RegExp) =>
  [...sent]
    .reverse()
    .find((m) => m.to === to && subject.test(m.subject))!
    .text.match(/^([\w-]{43})$/m)![1]!;

beforeAll(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await migrate(pool);
  server = await buildApp({ pool, rateLimitMax: 10_000, strictRateLimitMax: 10_000 });
  url = await server.app.listen({ port: 0, host: "127.0.0.1" });
  keys = await createStore(pool, "Mail Store");
});
afterAll(async () => {
  await server.app.close();
  await pool.end();
});

describe("password reset and verification", () => {
  it("verifies, resets once, and signs out old sessions", async () => {
    const c = createCommerce({ apiUrl: url, publicKey: keys.publicKey });
    const email = "r@example.com";
    await c.auth.register({ email, password: "first-password-1", name: "R" });
    await flush();
    await c.auth.verifyEmail(tokenFrom(email, /Verify/));

    await c.auth.requestPasswordReset(email);
    await c.auth.requestPasswordReset("nobody@example.com");
    await flush();
    expect(sent.some((m) => m.to === "nobody@example.com")).toBe(false);
    const token = tokenFrom(email, /Reset/);
    await c.auth.resetPassword({ token, password: "second-password-2" });
    await expect(c.auth.resetPassword({ token, password: "third-password-3" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(c.customers.me()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(c.auth.login({ email, password: "first-password-1" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(c.auth.login({ email, password: "second-password-2" })).resolves.toMatchObject({ email });
    expect((await pool.query("SELECT count(*)::int AS n FROM emails WHERE data <> '{}'")).rows[0].n).toBe(0);
  });
  it("retries a failed send", async () => {
    await createCommerce({ apiUrl: url, publicKey: keys.publicKey }).auth.requestPasswordReset("r@example.com");
    await deliverDue(pool, {
      send: async () => {
        throw new Error("down");
      },
    });
    const row = (await pool.query("SELECT status, attempts, next_attempt_at > now() AS later FROM emails ORDER BY id DESC LIMIT 1"))
      .rows[0];
    expect(row).toEqual({ status: "queued", attempts: 1, later: true });
  });
});

describe("staff login", () => {
  it("scopes the session to its store and ends on logout", async () => {
    await createAdminUser(pool, keys.storeId, "owner@example.com", "a-long-test-password");
    const login = (password: string) =>
      fetch(`${url}/v1/admin/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "owner@example.com", password }),
      });
    expect((await login("wrong")).status).toBe(401);
    const { token } = await (await login("a-long-test-password")).json();
    const stats = () => fetch(`${url}/v1/admin/analytics`, { headers: { "x-admin-token": token } });
    expect((await (await stats()).json()).totals.orders).toBe(0);
    await fetch(`${url}/v1/admin/logout`, { method: "POST", headers: { "x-admin-token": token } });
    expect((await stats()).status).toBe(401);
  });
});
