// Prepares everything once: database, tables, a store with sample products, your login, and the key for the shop.
// It never changes a store that exists. To start over, drop the database and run it again.
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createAdmin } from "@xevnox/commerce/admin";
import { buildApp, createAdminUser, createPool, createStore, migrate } from "@xevnox/commerce-server";
import { categories, products } from "./products.mjs";

process.loadEnvFile(new URL(".env", import.meta.url));
const url = process.env.DATABASE_URL;
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

// ---- Database ----
const name = decodeURIComponent(new URL(url).pathname.slice(1));
let pool = createPool(url);
await pool.query("SELECT 1").catch(async (e) => {
  await pool.end();
  if (e.code === "28P01") stop("PostgreSQL refuses the password. Correct DATABASE_URL in server/.env.");
  if (e.code !== "3D000")
    stop(
      `PostgreSQL does not answer (${e.code ?? e.message}). Start it, for example with "docker compose up -d", or correct DATABASE_URL in server/.env.`,
    );
  const server = createPool(Object.assign(new URL(url), { pathname: "/postgres" }).href);
  await server.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`);
  await server.end();
  pool = createPool(url);
});
await migrate(pool);
if ((await pool.query("SELECT 1 FROM stores LIMIT 1")).rowCount) {
  await pool.end();
  stop(`The database "${name}" already has a store, and nothing was changed. To start over, drop the database first.`);
}

// ---- Store ----
const store = await createStore(pool, "__TITLE__", {
  currency: "__CURRENCY__",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
});
// Everything else goes through the admin API, as any program of yours could do it.
const { app } = await buildApp({ pool, rateLimitMax: 10_000 });
const admin = createAdmin({ apiUrl: await app.listen({ port: 0, host: "127.0.0.1" }), secretKey: store.secretKey });
await admin.settings.update({ storefrontUrl: "http://localhost:3000", paymentReturnUrl: "http://localhost:3000/order" });
const ids = new Map();
for (const [position, [title, above]] of categories.entries())
  ids.set(title, (await admin.categories.create({ name: title, parentId: ids.get(above), position })).id);
for (const product of products) await admin.products.create({ ...product, status: "active" });
await admin.shipping.create({ name: "Standard", country: "*", price: 500, freeOver: 10_000 });
await admin.shipping.create({ name: "Express", country: "__COUNTRY__", price: 1500 });
await admin.discounts.create({ code: "WELCOME10", type: "percent", value: 10 });
await app.close();

// ---- Login and keys ----
const email = process.env.ADMIN_EMAIL ?? "owner@example.com";
const password = process.env.ADMIN_PASSWORD ?? randomBytes(12).toString("base64url");
await createAdminUser(pool, store.storeId, email, password);
await pool.end();
await writeFile(
  new URL("../shop/.env.local", import.meta.url),
  `__API_VARIABLE__=http://localhost:4000\n__KEY_VARIABLE__=${store.publicKey}\n`,
);
console.log(`
Your store is ready.

  Dashboard   http://localhost:4000/admin
  Email       ${email}
  Password    ${password}

  Secret key  ${store.secretKey}
              For programs on your server only. It is not stored anywhere, so keep it in a safe place, or make a new one in the dashboard.

The shop's public key is in shop/.env.local. Start both with: __RUN__ dev`);
