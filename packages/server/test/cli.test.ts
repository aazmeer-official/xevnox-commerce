import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCommerce, memoryStorage } from "@xevnox/commerce";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { pool } from "./helpers.js";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test";
let cwd: string;
let publicKey: string;
let storeId: string;
const running: ChildProcess[] = [];

/** Starts a command in an empty folder, with nothing in its environment but what the test gives. */
function start(args: string[], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [CLI, ...args], {
    cwd,
    env: Object.assign({} as NodeJS.ProcessEnv, { PATH: process.env.PATH, DATABASE_URL }, env),
  });
  running.push(child);
  const out = { text: "" };
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (d) => {
      out.text += d;
    });
  const ended = new Promise<number | null>((resolve) => child.on("close", resolve));
  return { child, out, ended };
}
async function run(args: string[], env?: Record<string, string>) {
  const { out, ended } = start(args, env);
  return { status: await ended, text: out.text };
}
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
async function serve(env: Record<string, string>) {
  const port = await freePort();
  const server = start(["serve"], { PORT: String(port), ...env });
  const url = `http://127.0.0.1:${port}`;
  await expect
    .poll(
      () =>
        fetch(`${url}/health/ready`).then(
          (r) => r.status,
          () => 0,
        ),
      { timeout: 10_000 },
    )
    .toBe(200);
  return { ...server, url };
}
beforeAll(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  cwd = await mkdtemp(join(tmpdir(), "xev-cli-"));
});
afterEach(() => {
  for (const child of running.splice(0)) child.kill("SIGKILL");
});
afterAll(() => pool.end());

describe("a new project from the command line", () => {
  it("gets a private .env that is never overwritten", async () => {
    expect(await run(["init"])).toMatchObject({ status: 0 });
    expect((await stat(join(cwd, ".env"))).mode & 0o777).toBe(0o600);
    await writeFile(join(cwd, ".env"), "PUBLIC_URL=http://mine\n");
    expect((await run(["init"])).text).toContain(".env already exists and was not changed");
    expect(await readFile(join(cwd, ".env"), "utf8")).toBe("PUBLIC_URL=http://mine\n");
  });
  it("is set up step by step, and every step says what is wrong", async () => {
    expect((await run(["nonsense"])).text).toContain('Unknown command "nonsense"');
    expect(await run(["doctor"])).toMatchObject({ status: 1, text: expect.stringContaining("Migrations missing") });
    expect((await run(["migrate"])).text).toMatch(/Applied: 001_init\.sql, .*005_commerce\.sql/);
    expect((await run(["migrate"])).text).toContain("nothing new");
    expect((await run(["create-admin", "me@example.com"], { ADMIN_PASSWORD: "a-long-password" })).text).toContain(
      "run seed or create-store first",
    );
    const store = await run(["create-store", "Karachi Books", "PKR", "Asia/Karachi"]);
    storeId = store.text.match(/store_\w+/)![0];
    publicKey = store.text.match(/pk_\S+/)![0];
    expect((await pool.query("SELECT name, currency, timezone FROM stores")).rows).toEqual([
      { name: "Karachi Books", currency: "pkr", timezone: "Asia/Karachi" },
    ]);
    expect(await run(["create-admin", "me@example.com"])).toMatchObject({ status: 1, text: expect.stringContaining("Set ADMIN_PASSWORD") });
    expect(await run(["create-admin", "me@example.com"], { ADMIN_PASSWORD: "short" })).toMatchObject({ status: 1 });
    expect(await run(["create-admin", "me@example.com"], { ADMIN_PASSWORD: "a-long-password" })).toMatchObject({ status: 0 });
    expect(await run(["doctor"], { NODE_ENV: "development" })).toMatchObject({
      status: 0,
      text: expect.stringContaining("are consistent"),
    });
    expect(await run(["doctor"])).toMatchObject({ status: 1, text: expect.stringContaining("a live server needs https") });
    expect(await run(["doctor"], { ENABLE_MOCK_PAYMENTS: "true", NODE_ENV: "production" })).toMatchObject({ status: 1 });
  });
  it("asks the payment providers whether the keys work", async () => {
    await writeFile(
      join(cwd, "shop.config.mjs"),
      `const pays = (name, check) => ({ name, version: "1", permissions: ["payments"], setup: (x) => x.addPaymentProvider({ name, check }) });
      export default { plugins: [
        pays("good", async () => "test mode"),
        pays("bad", process.env.WRONG_KEY && (async () => { throw new Error("Invalid API Key provided") })),
      ] };`,
    );
    const env = { NODE_ENV: "development", XEVNOX_CONFIG: "shop.config.mjs" };
    const fine = await run(["doctor"], env);
    expect(fine.status).toBe(0);
    expect(fine.text).toContain("ok    good accepts the keys: test mode");
    expect(fine.text).toContain("note  bad is set up. Only a payment shows whether its keys are right");
    const wrong = await run(["doctor"], { ...env, WRONG_KEY: "1" });
    expect(wrong.status).toBe(1);
    expect(wrong.text).toContain("FAIL  bad cannot be used: Invalid API Key provided");
  });
  it.each([
    [{ RATE_LIMIT_MAX: "3OO" }, 'RATE_LIMIT_MAX must be a whole number, but it is "3OO"'],
    [{ DATABASE_POOL_MAX: "0" }, "DATABASE_POOL_MAX must be a whole number"],
    [{ CORS_ORIGINS: "http://localhost:3000, https://shop.example/" }, "CORS_ORIGINS must be addresses like https://shop.example"],
    [{ CORS_ORIGINS: "*" }, "CORS_ORIGINS must be addresses"],
    [{ PUBLIC_URL: "api.shop.example" }, "PUBLIC_URL must be a whole address"],
    [{ STAFF_MFA: "off" }, "STAFF_MFA must be required or optional"],
    [{ ENABLE_MOCK_PAYMENTS: "yes" }, "ENABLE_MOCK_PAYMENTS must be true or false"],
    [{ RESEND_API_KEY: "re_test" }, "Also set EMAIL_FROM, or leave out RESEND_API_KEY"],
  ])("does not start with a mistake in the settings: %o", async (mistake, text) => {
    const env = { NODE_ENV: "development", PORT: String(await freePort()), ...(mistake as Record<string, string>) };
    for (const command of ["serve", "doctor"])
      expect(await run([command], env)).toMatchObject({ status: 1, text: expect.stringContaining(text) });
  });
  it("asks for two-step sign-in on a live server, whatever the settings say, and can reset it", async () => {
    const live = { PORT: String(await freePort()), STAFF_MFA: "optional" };
    expect(await run(["serve"], live)).toMatchObject({
      status: 1,
      text: expect.stringContaining("Optional two-step sign-in needs NODE_ENV"),
    });
    expect((await run(["doctor"], { NODE_ENV: "development" })).text).toContain("1 staff with far-reaching rights have not set up");
    expect(await run(["reset-mfa", "me@example.com"])).toMatchObject({ status: 1, text: expect.stringContaining("not switched on") });
    await pool.query("UPDATE admin_users SET totp_secret='ABCDEFGH', totp_enabled_at=now()");
    expect(await run(["reset-mfa", "me@example.com"])).toMatchObject({ status: 0 });
    expect((await pool.query("SELECT totp_secret FROM admin_users")).rows).toEqual([{ totp_secret: null }]);
  });
  it("can close a shop and open it again", async () => {
    await run(["suspend-store", storeId]);
    expect((await pool.query("SELECT status FROM stores")).rows[0].status).toBe("suspended");
    await run(["activate-store", storeId]);
    expect((await pool.query("SELECT status FROM stores")).rows[0].status).toBe("active");
    expect(await run(["suspend-store", "store_x"])).toMatchObject({
      status: 1,
      text: expect.stringContaining("There is no store with this id"),
    });
  });
});

describe("serve", () => {
  const register = (url: string, email: string) =>
    createCommerce({ apiUrl: url, publicKey, storage: memoryStorage() }).auth.register({ email, password: "a-long-password", name: "A" });
  it("behaves like a live server when NODE_ENV was forgotten", async () => {
    const refused = await run(["serve"], { PORT: String(await freePort()), ENABLE_MOCK_PAYMENTS: "true" });
    expect(refused).toMatchObject({ status: 1, text: expect.stringContaining("Mock payments need NODE_ENV") });
    const { url, out, child, ended } = await serve({ PUBLIC_URL: "https://api.example.com" });
    expect(out.text).toContain("emails stay queued");
    await register(url, "live@example.com");
    await new Promise((r) => setTimeout(r, 1500)); // Long enough for the worker to have printed it.
    // The link in the email confirms the address, and others reset passwords. Neither belongs in a log.
    expect(out.text).not.toContain("Verify your email");
    expect((await pool.query("SELECT status FROM emails WHERE recipient='live@example.com'")).rows).toEqual([{ status: "queued" }]);
    child.kill("SIGTERM");
    expect(await ended).toBe(0);
  });
  it("prints emails on a developer's machine", async () => {
    const { url, out } = await serve({ NODE_ENV: "development", ENABLE_MOCK_PAYMENTS: "true" });
    await register(url, "dev@example.com");
    await expect.poll(() => out.text, { timeout: 10_000 }).toContain("Verify your email");
    expect(out.text).toContain("Mock payments are ON");
  });
  it("treats an empty setting as one that is not set, as .env.example has them", async () => {
    const { out, child, ended } = await serve({ NODE_ENV: "development", HOST: "", PUBLIC_URL: "", SHUTDOWN_SECONDS: "", WORKER: "" });
    // An empty HOST would open the server to the whole network.
    expect(out.text.match(/listening at (http:[^"]+):\d+/gi)).toHaveLength(1);
    expect(out.text).toContain("listening at http://127.0.0.1:");
    expect(out.text).not.toContain("PUBLIC_URL is not set");
    child.kill("SIGTERM");
    expect(await ended).toBe(0);
  });
});
