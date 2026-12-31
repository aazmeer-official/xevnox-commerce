// Creates three demo stores in a database whose name contains "demo", then writes the storefronts' .env.local files.
// Run it again to start over: the demo database is wiped every time.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createAdmin } from "@xevnox/commerce/admin";
import { buildApp, createAdminUser, createPool, createStore, diskStorage, migrate } from "@xevnox/commerce-server";
import { stores } from "./demo-data.mjs";

const root = new URL("..", import.meta.url);
const path = (p) => new URL(p, root);
const databaseUrl = process.env.DEMO_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_demo";
const databaseName = decodeURIComponent(new URL(databaseUrl).pathname.slice(1));
if (!databaseName.includes("demo")) throw new Error(`Refusing to wipe "${databaseName}": the database name must contain "demo"`);
process.env.NODE_ENV ??= "development";

const api = "http://localhost:4000";
const media = ".demo/media";
await rm(path(".demo"), { recursive: true, force: true });
await mkdir(path(media), { recursive: true });

const pool = createPool(databaseUrl);
await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
await migrate(pool);
// Everything below goes through the real admin API, exactly as your own import script would.
const { app } = await buildApp({
  pool,
  allowPrivateWebhooks: true,
  rateLimitMax: 10_000,
  storage: diskStorage({ dir: path(media).pathname, publicUrl: api }),
});
const local = await app.listen({ port: 0, host: "127.0.0.1" });

const credentials = {};
for (const s of stores) {
  const keys = await createStore(pool, s.name, { currency: s.currency, timezone: s.timezone });
  const admin = createAdmin({ apiUrl: local, secretKey: keys.secretKey });
  await admin.settings.update({ storefrontUrl: s.url });
  for (const { images, ...product } of s.products) {
    const urls = [];
    for (const name of images) urls.push((await admin.media.upload(await readFile(path(`examples/assets/${name}.webp`)))).url);
    await admin.products.create({ ...product, images: urls, status: "active" });
  }
  for (const m of s.shipping) await admin.shipping.create(m);
  for (const t of s.taxes) await admin.taxes.set(t);
  for (const d of s.discounts) await admin.discounts.create(d);
  const password = randomBytes(12).toString("base64url");
  const email = `owner@${s.id}.example`;
  await createAdminUser(pool, keys.storeId, email, password);
  credentials[s.id] = { email, password, storeId: keys.storeId, storefront: s.url };

  const env = s.env({ api, publicKey: keys.publicKey });
  if (s.id === "taana") {
    const hook = await admin.webhooks.create({
      url: `${s.url}/api/commerce`,
      events: ["product.created", "product.updated", "inventory.updated"],
    });
    env.COMMERCE_WEBHOOK_SECRET = hook.secret;
  }
  await writeFile(
    path(`${s.directory}/.env.local`),
    `${Object.entries(env)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n")}\n`,
  );
}
await app.close();
await pool.end();
await writeFile(path(".demo/credentials.json"), JSON.stringify(credentials, null, 2));
await writeFile(
  path(".env.demo"),
  [
    "NODE_ENV=development",
    `DATABASE_URL=${databaseUrl}`,
    "PORT=4000",
    `PUBLIC_URL=${api}`,
    `MEDIA_DIR=${media}`,
    "ENABLE_MOCK_PAYMENTS=true",
    "ALLOW_PRIVATE_WEBHOOKS=true",
    `CORS_ORIGINS=${stores.map((s) => s.url).join(",")}`,
    "RATE_LIMIT_MAX=5000",
    "",
  ].join("\n"),
);
console.log("Demo stores created. Payments are simulated: no money is ever charged.\n\nAdmin dashboard: http://localhost:4000/admin");
for (const [id, c] of Object.entries(credentials)) console.log(`  ${id.padEnd(10)} ${c.email}  ${c.password}  storefront ${c.storefront}`);
console.log("\nStart everything with: pnpm demo");
