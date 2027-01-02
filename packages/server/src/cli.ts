#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type AppOptions, buildApp } from "./app.js";
import { backupAge, backupIsLate } from "./backups.js";
import { createProduct, productInput } from "./catalog.js";
import { audit, createPool, createStore, migrate, newId, one, type Pool, pendingMigrations } from "./db.js";
import { consoleEmail, resendEmail } from "./email.js";
import { reasonOf } from "./errors.js";
import { checkIntegrity } from "./integrity.js";
import { PRIVILEGED } from "./mfa.js";
import { type CommercePlugin, PluginHost } from "./plugins.js";
import { resetStaffPassword } from "./recovery.js";
import { createAdminUser, resetMfaByEmail } from "./staff.js";
import { diskStorage } from "./storage.js";

const USAGE = `Usage: xevnox <command>
  init                                       write .env and xevnox.config.mjs for a new project (never overwrites)
  migrate                                    apply database migrations
  seed                                       create a small demo store and print its keys
  create-store <name> [currency] [timezone]  create an empty store and print its keys
  create-admin <email> [storeId] [role]      create a staff login (password from ADMIN_PASSWORD)
  reset-password <email>                     set a new password (from ADMIN_PASSWORD) for a staff login
  reset-mfa <email>                          switch off two-step sign-in for somebody who lost phone and recovery codes
  suspend-store <storeId>                    stop a store's public API (staff can still sign in)
  activate-store <storeId>                   undo suspend-store
  doctor                                     check the configuration, the database and the consistency of all data
  dev                                        migrate, then serve with development settings and mock payments
  serve                                      start the API, dashboard and background worker`;
const [command, ...args] = process.argv.slice(2);
const stop = (message: string): never => {
  console.error(message);
  process.exit(1);
};
if (existsSync(".env")) process.loadEnvFile(".env"); // Real environment variables win over the file.
const env = process.env;
// "HOST=" without a value means not set, as in .env.example. Otherwise it would open the server to the whole network.
for (const name of Object.keys(env)) if (env[name] === "") delete env[name];

const ENV_FILE = `# Development settings. On a live server set real environment variables instead of using this file, with NODE_ENV=production.
NODE_ENV=development
DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/DATABASE
PORT=4000
# The address under which browsers and payment providers reach this API.
PUBLIC_URL=http://localhost:4000
CORS_ORIGINS=http://localhost:3000
MEDIA_DIR=./media
METRICS_TOKEN=${randomBytes(24).toString("base64url")}
# Stripe test keys: https://dashboard.stripe.com/test/apikeys
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
# Emails are printed to the terminal until these are set.
RESEND_API_KEY=
EMAIL_FROM=
`;
const CONFIG_FILE = `// Plugins add payment providers, shipping rates, emails and rules. See docs/extend/plugins.
export default { plugins: [] };
`;

interface Config {
  plugins?: CommercePlugin[];
  onError?: AppOptions["onError"];
}
async function loadConfig(): Promise<Config> {
  const path = resolve(env.XEVNOX_CONFIG ?? "xevnox.config.mjs");
  return existsSync(path) ? ((await import(pathToFileURL(path).href)).default ?? {}) : {};
}
const developing = () => env.NODE_ENV === "development" || env.NODE_ENV === "test";
// Typing mistakes stop the server instead of passing silently. "RATE_LIMIT_MAX=3OO" would otherwise be no limit at all.
function wrong(name: string, need: string): never {
  throw new Error(`${name} must be ${need}, but it is "${env[name]}"`);
}
function whole(name: string): number | undefined {
  const value = env[name];
  if (value === undefined) return;
  return /^[1-9]\d{0,8}$/.test(value) ? Number(value) : wrong(name, "a whole number");
}
const choice = (name: string, ...allowed: string[]) =>
  env[name] === undefined || allowed.includes(env[name]) ? env[name] : wrong(name, allowed.join(" or "));
/** What the server reads from its environment, checked. Plugins read their own settings in the configuration file. */
function settings() {
  const port = whole("PORT") ?? 4000;
  // Anything that is not clearly a developer's machine counts as a live server, also when NODE_ENV was forgotten.
  const publicUrl = env.PUBLIC_URL ?? (developing() ? `http://localhost:${port}` : undefined);
  if (publicUrl && !/^https?:\/\/[^/\s]+\S*$/.test(publicUrl)) wrong("PUBLIC_URL", "a whole address like https://api.shop.example");
  const corsOrigins = env.CORS_ORIGINS?.split(",").flatMap((origin) => origin.trim() || []);
  // Browsers send only the scheme, the host and the port. Anything more would never be recognised.
  if (corsOrigins?.some((origin) => !/^[a-z][a-z0-9+.-]*:\/\/[^/\sA-Z]+$/.test(origin)))
    wrong("CORS_ORIGINS", "addresses like https://shop.example in small letters, without a path or a slash at the end");
  const [apiKey, from, trust] = [env.RESEND_API_KEY, env.EMAIL_FROM, env.TRUST_PROXY];
  // With only one of the two, every email would stay in the queue.
  if (apiKey && !from) throw new Error("Also set EMAIL_FROM, or leave out RESEND_API_KEY");
  if (from && !apiKey) throw new Error("Also set RESEND_API_KEY, or leave out EMAIL_FROM");
  return {
    port,
    publicUrl,
    corsOrigins,
    email: apiKey && from ? resendEmail({ apiKey, from }) : undefined,
    rateLimitMax: whole("RATE_LIMIT_MAX"),
    strictRateLimitMax: whole("RATE_LIMIT_STRICT_MAX"),
    shutdownSeconds: whole("SHUTDOWN_SECONDS") ?? 25,
    trustProxy: trust && /^\d+$/.test(trust) ? Number(trust) : trust,
    enableMock: choice("ENABLE_MOCK_PAYMENTS", "true", "false") === "true",
    allowPrivateWebhooks: choice("ALLOW_PRIVATE_WEBHOOKS", "true", "false") === "true",
    operatorEmail: env.OPERATOR_EMAIL,
    staffMfa: choice("STAFF_MFA", "required", "optional") as AppOptions["staffMfa"],
    worker: choice("WORKER", "on", "off") !== "off",
  };
}

const commands: Record<string, (pool: Pool) => Promise<void>> = {
  async migrate(pool) {
    console.log("Applied:", (await migrate(pool)).join(", ") || "nothing new");
  },
  async seed(pool) {
    const store = await createStore(pool, "Demo Store");
    await createProduct(
      pool,
      store.storeId,
      productInput.parse({
        title: "Classic Tee",
        slug: "classic-tee",
        category: "apparel",
        status: "active",
        variants: [
          { sku: "TEE-M", title: "M", options: { size: "M" }, price: 2000, stock: 25 },
          { sku: "TEE-L", title: "L", options: { size: "L" }, price: 2000, stock: 25 },
        ],
      }),
    );
    const zone = newId("zone");
    await pool.query("INSERT INTO shipping_zones (id,store_id,name,countries) VALUES ($1,$2,'Everywhere','{*}')", [zone, store.storeId]);
    await pool.query("INSERT INTO shipping_methods (id,store_id,name,zone_id,price,free_over) VALUES ($1,$2,'Standard',$3,500,5000)", [
      newId("ship"),
      store.storeId,
      zone,
    ]);
    await pool.query("INSERT INTO coupons (id,store_id,code,type,value) VALUES ($1,$2,'WELCOME10','percent',10)", [
      newId("cpn"),
      store.storeId,
    ]);
    console.log(`Seeded store ${store.storeId}. Keys are shown once:\n  public: ${store.publicKey}\n  secret: ${store.secretKey}`);
  },
  async "create-store"(pool) {
    const [name = stop(USAGE), currency = "usd", timezone = "UTC"] = args;
    const store = await createStore(pool, name, { currency: currency.toLowerCase(), timezone });
    console.log(`Created store ${store.storeId}. Keys are shown once:\n  public: ${store.publicKey}\n  secret: ${store.secretKey}`);
  },
  async "create-admin"(pool) {
    // Password comes from the environment so it does not land in shell history as an argument.
    const [email = stop(USAGE), storeArg, role = "owner"] = args;
    const password = env.ADMIN_PASSWORD ?? stop("Set ADMIN_PASSWORD (at least 12 characters)");
    const stores = (await pool.query("SELECT id, name FROM stores ORDER BY created_at")).rows;
    const storeId =
      storeArg ??
      (stores.length === 1
        ? stores[0].id
        : stop(
            `Pass a storeId. Stores:\n${stores.map((s) => `  ${s.id}  ${s.name}`).join("\n") || "  none, run seed or create-store first"}`,
          ));
    await createAdminUser(pool, storeId, email, password, role);
    console.log("Admin created. Sign in at /admin");
  },
  async "reset-password"(pool) {
    await resetStaffPassword(pool, args[0] ?? stop(USAGE), env.ADMIN_PASSWORD ?? stop("Set ADMIN_PASSWORD (at least 12 characters)"));
    console.log("The password is changed, and the account is signed out everywhere. Two-step sign-in stays as it was.");
  },
  async "reset-mfa"(pool) {
    await resetMfaByEmail(pool, args[0] ?? stop(USAGE));
    console.log("Two-step sign-in is off for this account, and it is signed out everywhere. It is set up again at the next sign-in.");
  },
  "suspend-store": (pool) => setStatus(pool, "suspended"),
  "activate-store": (pool) => setStatus(pool, "active"),
  async doctor(pool) {
    let problems = 0;
    const say = (ok: boolean | "note", text: string) => {
      if (ok === false) problems++;
      console.log(`${ok === "note" ? "note " : ok ? "ok   " : "FAIL "} ${text}`);
    };
    say(Number(process.versions.node.split(".")[0]) >= 22, `Node.js ${process.versions.node} (22 or newer)`);
    const { version } = (await one(pool, "SELECT current_setting('server_version') AS version, 1 AS ok"))!;
    say(Number.parseInt(version, 10) >= 15, `PostgreSQL ${version} (15 or newer)`);
    const missing = await pendingMigrations(pool);
    say(
      missing.length === 0,
      missing.length ? `Migrations missing: ${missing.join(", ")}. Run "xevnox migrate"` : "All migrations are applied",
    );
    if (!missing.length) {
      const broken = await checkIntegrity(pool);
      for (const b of broken) say(false, `${b.check}: ${b.count} wrong, for example ${b.examples.join(", ")}`);
      if (!broken.length) say(true, "Stock, orders, payments, refunds and gift cards are consistent");
      const hours = await backupAge(pool);
      if (hours === null) say("note", "deploy/backup.sh has never made a backup of this database");
      else say(!backupIsLate(hours), `The newest backup is ${Math.floor(hours)} hours old`);
      const open = (await one(
        pool,
        "SELECT count(*)::int AS n FROM admin_users u LEFT JOIN staff_roles r ON r.store_id=u.store_id AND r.name=u.role WHERE totp_enabled_at IS NULL AND (u.role IN ('owner','manager') OR r.permissions && $1)",
        [PRIVILEGED],
      ))!.n;
      if (open)
        say(
          "note",
          `${open} staff with far-reaching rights have not set up two-step sign-in yet. A live server asks them at the next sign-in`,
        );
    }
    let checked: ReturnType<typeof settings> | undefined;
    try {
      checked = settings();
    } catch (e) {
      say(false, reasonOf(e));
    }
    const production = !developing();
    if (production && env.ENABLE_MOCK_PAYMENTS === "true") say(false, "ENABLE_MOCK_PAYMENTS must be off in production");
    say(
      env.PUBLIC_URL ? (production ? env.PUBLIC_URL.startsWith("https://") : true) : "note",
      env.PUBLIC_URL
        ? `PUBLIC_URL is ${env.PUBLIC_URL}${production ? " (a live server needs https; on your own machine set NODE_ENV=development)" : ""}`
        : "PUBLIC_URL is not set: download links and payment pages that send customers back will not work",
    );
    say(
      env.CORS_ORIGINS ? true : "note",
      env.CORS_ORIGINS
        ? `Browsers may call the API from ${env.CORS_ORIGINS}`
        : "CORS_ORIGINS is not set: browsers on other addresses cannot call the API",
    );
    say(
      env.MEDIA_DIR ? true : "note",
      env.MEDIA_DIR ? "Uploads are stored on disk" : "MEDIA_DIR is not set: uploads are off unless a plugin provides storage",
    );
    try {
      const plugins = (await loadConfig()).plugins ?? [];
      say(true, `Plugins in the configuration: ${plugins.map((p) => p.name).join(", ") || "none"}`);
      const host = new PluginHost({ info: () => undefined, warn: console.warn, error: console.error });
      await host.load(plugins);
      for (const p of host.payments)
        if (!p.check) say("note", `${p.name} is set up. Only a payment shows whether its keys are right`);
        else
          await p.check().then(
            (found) => say(true, `${p.name} accepts the keys: ${found}`),
            (e) => say(false, `${p.name} cannot be used: ${reasonOf(e)}`),
          );
      await host.close();
      if (!host.payments.length)
        say("note", "No payment provider plugin is configured. Cash on delivery and bank transfer can be set up in the dashboard.");
      if (checked && !checked.email && !plugins.some((p) => p.permissions?.includes("email")))
        say("note", "No email provider is configured");
    } catch (e) {
      say(false, `The configuration cannot be used: ${reasonOf(e)}`);
    }
    if (problems) stop(`\n${problems} problem${problems > 1 ? "s" : ""} found`);
  },
  async dev(pool) {
    env.NODE_ENV ??= "development";
    env.ENABLE_MOCK_PAYMENTS ??= "true";
    env.ALLOW_PRIVATE_WEBHOOKS ??= "true";
    await commands.migrate!(pool);
    await commands.serve!(pool);
    const here = `http://localhost:${settings().port}`;
    console.log(`\nAPI        ${here}\nDashboard  ${here}/admin\n`);
  },
  async serve(pool) {
    const { port, publicUrl, shutdownSeconds, worker: runsJobs, ...options } = settings();
    // Provider-specific code lives in plugins, listed in this optional file.
    const config = await loadConfig();
    const {
      app,
      worker,
      plugins: host,
    } = await buildApp({
      pool,
      publicUrl,
      plugins: config.plugins ?? [],
      onError: config.onError,
      logger: true,
      storage: env.MEDIA_DIR ? diskStorage({ dir: env.MEDIA_DIR, publicUrl: publicUrl ?? `http://localhost:${port}` }) : undefined,
      metricsToken: env.METRICS_TOKEN,
      platformToken: env.PLATFORM_TOKEN,
      ...options,
    });
    if (options.enableMock) app.log.warn("Mock payments are ON: orders can be placed without paying");
    if (!publicUrl) app.log.warn("PUBLIC_URL is not set: download links and payment pages that send customers back will not work");
    if (!host.email) {
      // Printed emails contain links that reset passwords, which do not belong in the log of a live server.
      if (developing()) host.email = consoleEmail;
      else app.log.warn("No email provider configured: emails stay queued");
    }
    // Several API servers can share one database. WORKER=off leaves the background jobs to the others.
    if (runsJobs) worker.start();
    let closing = false;
    const shutdown = async (signal: string) => {
      if (closing) return;
      closing = true;
      app.log.info(`${signal}: finishing open requests and jobs`);
      // Whatever is still running after this is safe to cut off: it is resumed from the database by the next server.
      setTimeout(() => process.exit(1), shutdownSeconds * 1000).unref();
      await app.close();
      await pool.end();
    };
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void shutdown(signal));
    await app.listen({ port, host: env.HOST ?? "127.0.0.1" });
  },
};
async function setStatus(pool: Pool, status: "active" | "suspended") {
  const [storeId = stop(USAGE)] = args;
  const res = await pool.query("UPDATE stores SET status=$2, suspended_for=$3 WHERE id=$1", [
    storeId,
    status,
    status === "suspended" ? "operator" : null,
  ]);
  if (!res.rowCount) stop("There is no store with this id");
  await audit(pool, storeId, "system", `store.${status}`, storeId);
  console.log(`The store is now ${status}.`);
}

if (!command || command === "help" || command === "--help") {
  console.log(USAGE);
  process.exit(0);
}
if (command === "init") {
  for (const [file, text] of [
    [".env", ENV_FILE],
    ["xevnox.config.mjs", CONFIG_FILE],
  ] as const) {
    await writeFile(file, text, { flag: "wx", mode: file === ".env" ? 0o600 : 0o644 }).then(
      () => console.log(`Created ${file}`),
      (e) => (e.code === "EEXIST" ? console.log(`${file} already exists and was not changed`) : stop(e.message)),
    );
  }
  console.log("Next: put your database address into .env, then run xevnox dev");
  process.exit(0);
}
const run = commands[command] ?? stop(`Unknown command "${command}"\n${USAGE}`);
try {
  const pool = createPool(env.DATABASE_URL ?? stop("DATABASE_URL is required"), { max: whole("DATABASE_POOL_MAX") });
  await run(pool);
  if (command !== "serve" && command !== "dev") await pool.end();
} catch (e) {
  stop(`${command} failed: ${reasonOf(e)}`);
}
