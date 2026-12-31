#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildApp } from "./app.js";
import { createProduct, productInput } from "./catalog.js";
import { createPool, createStore, migrate, newId } from "./db.js";
import { consoleEmail, resendEmail } from "./email.js";
import type { CommercePlugin } from "./plugins.js";
import { createAdminUser, ROLES, type Role } from "./staff.js";
import { diskStorage } from "./storage.js";

const USAGE = `Usage: xevnox <command>
  migrate                                    apply database migrations
  seed                                       create a small demo store and print its keys
  create-store <name> [currency] [timezone]  create an empty store and print its keys
  create-admin <email> [storeId] [role]      create a staff login (password from ADMIN_PASSWORD)
  serve                                      start the API, dashboard and background worker`;
const [command, ...args] = process.argv.slice(2);
const stop = (message: string): never => {
  console.error(message);
  process.exit(1);
};

if (existsSync(".env")) process.loadEnvFile(".env"); // Real environment variables win over the file.
const commands: Record<string, () => Promise<void>> = {
  async migrate() {
    console.log("Applied:", (await migrate(pool)).join(", ") || "nothing new");
  },
  async seed() {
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
    await pool.query("INSERT INTO shipping_methods (id,store_id,name,country,price,free_over) VALUES ($1,$2,'Standard','*',500,5000)", [
      newId("ship"),
      store.storeId,
    ]);
    await pool.query("INSERT INTO coupons (id,store_id,code,type,value) VALUES ($1,$2,'WELCOME10','percent',10)", [
      newId("cpn"),
      store.storeId,
    ]);
    console.log(`Seeded store ${store.storeId}. Keys are shown once:\n  public: ${store.publicKey}\n  secret: ${store.secretKey}`);
  },
  async "create-store"() {
    const [name = stop(USAGE), currency = "usd", timezone = "UTC"] = args;
    const store = await createStore(pool, name, { currency: currency.toLowerCase(), timezone });
    console.log(`Created store ${store.storeId}. Keys are shown once:\n  public: ${store.publicKey}\n  secret: ${store.secretKey}`);
  },
  async "create-admin"() {
    // Password comes from the environment so it does not land in shell history as an argument.
    const [email = stop(USAGE), storeArg, role = "owner"] = args;
    const password = process.env.ADMIN_PASSWORD ?? stop("Set ADMIN_PASSWORD (at least 12 characters)");
    if (!ROLES.includes(role as Role)) stop(`Role must be one of: ${ROLES.join(", ")}`);
    const stores = (await pool.query("SELECT id, name FROM stores ORDER BY created_at")).rows;
    const storeId =
      storeArg ??
      (stores.length === 1
        ? stores[0].id
        : stop(
            `Pass a storeId. Stores:\n${stores.map((s) => `  ${s.id}  ${s.name}`).join("\n") || "  none, run seed or create-store first"}`,
          ));
    await createAdminUser(pool, storeId, email, password, role as Role);
    console.log("Admin created. Sign in at /admin");
  },
  async serve() {
    const env = process.env;
    const port = Number(env.PORT ?? 4000);
    const production = env.NODE_ENV === "production";
    // Provider-specific code lives in plugins, listed in this optional file.
    const configPath = resolve(env.XEVNOX_CONFIG ?? "xevnox.config.mjs");
    const plugins: CommercePlugin[] = existsSync(configPath) ? ((await import(pathToFileURL(configPath).href)).default?.plugins ?? []) : [];
    const email = env.RESEND_API_KEY && env.EMAIL_FROM ? resendEmail({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM }) : undefined;
    const trust = env.TRUST_PROXY;
    const {
      app,
      worker,
      plugins: host,
    } = await buildApp({
      pool,
      plugins,
      email,
      logger: true,
      enableMock: env.ENABLE_MOCK_PAYMENTS === "true",
      allowPrivateWebhooks: env.ALLOW_PRIVATE_WEBHOOKS === "true",
      storage: env.MEDIA_DIR ? diskStorage({ dir: env.MEDIA_DIR, publicUrl: env.PUBLIC_URL ?? `http://localhost:${port}` }) : undefined,
      corsOrigins: env.CORS_ORIGINS?.split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      rateLimitMax: env.RATE_LIMIT_MAX ? Number(env.RATE_LIMIT_MAX) : undefined,
      trustProxy: trust === undefined || trust === "" ? undefined : /^\d+$/.test(trust) ? Number(trust) : trust,
    });
    if (env.ENABLE_MOCK_PAYMENTS === "true") app.log.warn("Mock payments are ON: orders can be placed without paying");
    if (!host.email) {
      if (production) app.log.warn("No email provider configured: emails stay queued");
      else host.email = consoleEmail;
    }
    worker.start();
    const shutdown = async () => {
      await app.close();
      await pool.end();
    };
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void shutdown());
    await app.listen({ port, host: env.HOST ?? "127.0.0.1" });
  },
};
if (!command || command === "help" || command === "--help") {
  console.log(USAGE);
  process.exit(0);
}
const run = commands[command] ?? stop(`Unknown command "${command}"\n${USAGE}`);
const pool = createPool(process.env.DATABASE_URL ?? stop("DATABASE_URL is required"));
try {
  await run();
  if (command !== "serve") await pool.end();
} catch (e) {
  stop(`${command} failed: ${(e as Error).message}`);
}
