#!/usr/bin/env node
import { buildApp } from "./app.js";
import { createAdminUser } from "./admin-auth.js";
import { consoleEmail, deliverDue, resendEmail } from "./email.js";
import { createProduct, productInput } from "./catalog.js";
import { createPool, createStore, migrate, newId } from "./db.js";
import type { PaymentProvider } from "./providers.js";

const command = process.argv[2];
if (!["migrate", "seed", "serve", "create-admin"].includes(command ?? "")) {
  console.log("Usage: xevnox <migrate|seed|serve|create-admin <email> [storeId]>");
  process.exit(command ? 1 : 0);
}
const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is required"); process.exit(1); }
const pool = createPool(url);

if (command === "migrate") {
  console.log("Applied:", (await migrate(pool)).join(", ") || "nothing new");
  await pool.end();
} else if (command === "create-admin") {
  // Password comes from the environment so it does not land in shell history as an argument.
  const email = process.argv[3], password = process.env.ADMIN_PASSWORD;
  if (!email || !password) { console.error("Usage: ADMIN_PASSWORD=... xevnox create-admin <email> [storeId]"); process.exit(1); }
  const stores = (await pool.query("SELECT id FROM stores ORDER BY created_at")).rows;
  const storeId = process.argv[4] ?? (stores.length === 1 ? stores[0].id : undefined);
  if (!storeId) { console.error(`Pass a storeId. Stores: ${stores.map((s) => s.id).join(", ") || "none, run seed first"}`); process.exit(1); }
  await createAdminUser(pool, storeId, email, password);
  console.log("Admin created. Sign in at /admin");
  await pool.end();
} else if (command === "seed") {
  const store = await createStore(pool, "Demo Store");
  await createProduct(pool, store.storeId, productInput.parse({ title: "Classic Tee", slug: "classic-tee", category: "apparel", status: "active",
    variants: [{ sku: "TEE-M", title: "M", options: { size: "M" }, price: 2000, stock: 25 }, { sku: "TEE-L", title: "L", options: { size: "L" }, price: 2000, stock: 25 }] }));
  await pool.query("INSERT INTO shipping_methods VALUES ($1,$2,'Standard','*',500,5000)", [newId("ship"), store.storeId]);
  await pool.query("INSERT INTO coupons (id,store_id,code,type,value) VALUES ($1,$2,'WELCOME10','percent',10)", [newId("cpn"), store.storeId]);
  console.log(`Seeded. Keys are shown once:\n  public: ${store.publicKey}\n  secret: ${store.secretKey}`);
  await pool.end();
} else {
  const providers: PaymentProvider[] = [];
  const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } = process.env;
  if (STRIPE_SECRET_KEY && STRIPE_WEBHOOK_SECRET) {
    const name = "@xevnox/commerce-stripe";
    const { stripeProvider } = await import(name);
    providers.push(stripeProvider({ secretKey: STRIPE_SECRET_KEY, webhookSecret: STRIPE_WEBHOOK_SECRET }));
  }
  const { app, payments } = await buildApp({ pool, providers, logger: true, enableMock: process.env.ENABLE_MOCK_PAYMENTS === "true",
    corsOrigins: process.env.CORS_ORIGINS?.split(",") });
  const { RESEND_API_KEY, EMAIL_FROM } = process.env;
  const email = RESEND_API_KEY && EMAIL_FROM ? resendEmail({ apiKey: RESEND_API_KEY, from: EMAIL_FROM })
    : process.env.NODE_ENV !== "production" ? consoleEmail : undefined;
  if (!email) app.log.warn("No email provider configured: emails stay queued");
  const timer = setInterval(() => void payments.expireDue().catch((e) => app.log.error(e)), 60_000);
  const mailer = setInterval(() => { if (email) void deliverDue(pool, email).catch((e) => app.log.error(e)); }, 5_000);
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, async () => { clearInterval(timer); clearInterval(mailer); await app.close(); await pool.end(); });
  await app.listen({ port: Number(process.env.PORT ?? 4000), host: process.env.HOST ?? "127.0.0.1" });
}
