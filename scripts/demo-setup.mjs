// Creates three demo stores in a database whose name contains "demo", then writes the storefronts' .env.local files.
// Run it again to start over: the demo database is wiped every time.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createCommerce, memoryStorage } from "@xevnox/commerce";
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
  enableMock: true, // The sample orders are paid with the simulated provider, like everything in the demo.
  rateLimitMax: 10_000,
  storage: diskStorage({ dir: fileURLToPath(path(media)), publicUrl: api }),
});
const local = await app.listen({ port: 0, host: "127.0.0.1" });

/** What only a signed-in member of staff may do, such as entering the bank account. */
async function asStaff(email, password, path, method, body) {
  const call = async (p, m, b, headers = {}) => {
    const res = await fetch(`${local}/v1/admin${p}`, {
      method: m,
      body: JSON.stringify(b),
      headers: { "content-type": "application/json", ...headers },
    });
    if (!res.ok) throw new Error(`${p} responded ${res.status}: ${await res.text()}`);
    return res.json();
  };
  const { token } = await call("/login", "POST", { email, password });
  return call(path, method, body, { "x-admin-token": token });
}

const credentials = {};
for (const s of stores) {
  const keys = await createStore(pool, s.name, { currency: s.currency, timezone: s.timezone });
  const admin = createAdmin({ apiUrl: local, secretKey: keys.secretKey });
  await admin.settings.update({ storefrontUrl: s.url, paymentReturnUrl: s.returnUrl, ...s.settings });
  const products = new Map();
  for (const { images, variants, ...product } of s.products) {
    const urls = [];
    for (const name of images) urls.push((await admin.media.upload(await readFile(path(`examples/assets/${name}.webp`)))).url);
    const created = await admin.products.create({
      ...product,
      images: urls,
      status: "active",
      variants: variants.map(({ file: _file, ...v }) => v),
    });
    for (const [i, { file }] of variants.entries())
      if (file) await admin.products.addFile(created.variants[i].id, file, await readFile(path(`examples/assets/${file}`)));
    products.set(product.slug, created);
  }
  for (const { products: slugs, ...c } of s.collections) {
    const { id } = await admin.collections.create(c);
    await admin.collections.setProducts(
      id,
      slugs.map((slug) => products.get(slug).id),
    );
  }
  for (const m of s.shipping) await admin.shipping.create(m);
  for (const t of s.taxes) await admin.taxes.set(t);
  for (const d of s.discounts) await admin.discounts.create(d);
  const password = randomBytes(12).toString("base64url");
  const email = `owner@${s.id}.example`;
  await createAdminUser(pool, keys.storeId, email, password);
  if (s.bankTransfer) await asStaff(email, password, "/settings", "PATCH", { bankTransfer: s.bankTransfer });
  if (s.cashOnDelivery) await admin.settings.update({ cashOnDelivery: s.cashOnDelivery });
  const [card] = await admin.giftCards.create({ amount: s.sampleCard, note: "For trying out the demo store" });
  credentials[s.id] = { email, password, storeId: keys.storeId, storefront: s.url, giftCard: card.code };

  // A few finished orders, so the dashboard and the product pages have something real to show.
  for (const sale of s.sales) {
    const shop = createCommerce({ apiUrl: local, publicKey: keys.publicKey, storage: memoryStorage() });
    const [name, mail] = sale.customer;
    await shop.auth.register({ name, email: mail, password: randomBytes(12).toString("base64url") });
    for (const [slug, variant, quantity] of sale.items) await shop.cart.add(products.get(slug).variants[variant].id, quantity);
    const [method] = await shop.cart.shippingOptions(sale.to);
    const checkout = await shop.checkout.create({ email: mail, shippingAddress: sale.to, shippingMethodId: method.id });
    await shop.payments.create({ checkoutId: checkout.id, provider: "mock" });
    await shop.payments.mockComplete(checkout.id);
    const { order } = await shop.payments.verify(checkout.id);
    if (!sale.ship) continue;
    await admin.orders.ship(order.id, { carrier: sale.ship, trackingNumber: `DEMO-${order.number}` });
    await admin.orders.updateShipment(order.id, { status: "delivered" });
    const [rating, title, body] = sale.review;
    await shop.products.review(sale.items[0][0], { rating, title, body });
  }

  const env = s.env({ api, publicKey: keys.publicKey });
  // Used only when the server offers Stripe, see docs/payments/stripe.md. The stand-in lets the browser tests show the card form.
  const stripe = s.id === "taana" ? "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY" : "VITE_STRIPE_PUBLISHABLE_KEY";
  env[stripe] = process.env.STRIPE_PUBLISHABLE_KEY || "pk_test_stand_in";
  if (s.id === "taana") {
    const hook = await admin.webhooks.create({
      url: `${s.url}/api/commerce`,
      events: ["product.created", "product.updated", "product.deleted", "inventory.updated", "review.approved"],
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
    `PLATFORM_TOKEN=${randomBytes(32).toString("base64url")}`, // For http://localhost:4000/platform
    "ALLOW_PRIVATE_WEBHOOKS=true",
    `CORS_ORIGINS=${stores.map((s) => s.url).join(",")}`,
    "RATE_LIMIT_MAX=5000",
    "RATE_LIMIT_STRICT_MAX=1000", // The browser tests sign in far more often than a person.
    // The inbox that scripts/mailbox.mjs shows at http://localhost:8025
    "SMTP_HOST=127.0.0.1",
    "SMTP_PORT=2525",
    "SMTP_FROM=demo@example.com",
    "SMTP_INSECURE=true",
    "",
  ].join("\n"),
);
console.log(
  "Demo stores created. Payments are simulated: no money is ever charged.\n\nAdmin dashboard: http://localhost:4000/admin\nEvery email: http://localhost:8025",
);
for (const [id, c] of Object.entries(credentials))
  console.log(`  ${id.padEnd(10)} ${c.email}  ${c.password}  storefront ${c.storefront}  gift card ${c.giftCard}`);
console.log("\nStart everything with: pnpm demo");
