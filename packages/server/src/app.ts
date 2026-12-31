import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { readFile } from "node:fs/promises";
import Fastify, { type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { adminLogin } from "./admin-auth.js";
import * as cart from "./cart.js";
import * as catalog from "./catalog.js";
import { checkoutInput, createCheckout, getCheckout, shippingOptions } from "./checkout.js";
import * as customers from "./customers.js";
import { many, newId, one, sha256, type Pool } from "./db.js";
import { CommerceError, fail } from "./errors.js";
import * as orders from "./orders.js";
import * as recovery from "./recovery.js";
import { Payments } from "./payments.js";
import { MockProvider, type PaymentProvider } from "./providers.js";

export interface AppOptions {
  pool: Pool;
  providers?: PaymentProvider[];
  /** Never enable in production: anyone holding a checkout token could mark it paid. */
  enableMock?: boolean;
  corsOrigins?: string[];
  rateLimitMax?: number;
  logger?: boolean;
}

export async function buildApp(o: AppOptions) {
  const { pool } = o;
  if (o.enableMock && process.env.NODE_ENV === "production") throw new Error("Mock payments cannot be enabled in production");
  const mock = o.enableMock ? new MockProvider(pool) : undefined;
  const payments = new Payments(pool, [...(o.providers ?? []), ...(mock ? [mock] : [])]);

  const app = Fastify({ bodyLimit: 256 * 1024, logger: o.logger ? { redact: ["req.headers.authorization", "req.headers['x-api-key']", "req.headers['x-customer-token']", "req.headers['x-cart-token']", "req.headers['x-checkout-token']", "req.headers['x-admin-token']", "req.headers['idempotency-key']"] } : false });
  await app.register(helmet);
  await app.register(cors, { origin: o.corsOrigins ?? false });
  await app.register(rateLimit, { max: o.rateLimitMax ?? 300, timeWindow: "1 minute" });
  // Keep the exact bytes: webhook signatures are computed over the raw body.
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    (req as any).rawBody = body;
    if (req.url.startsWith("/webhooks/") || !body.length) return done(null, undefined);
    try { done(null, JSON.parse(body.toString())); } catch { done(new CommerceError("VALIDATION_ERROR", "Invalid JSON")); }
  });
  app.setErrorHandler((error: any, request, reply) => {
    let e: CommerceError;
    if (error instanceof CommerceError) e = error;
    else if (error instanceof ZodError) e = new CommerceError("VALIDATION_ERROR", "Invalid input", error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    else if (error.code === "23505") e = new CommerceError("CONFLICT", "A record with these values already exists");
    else if (error.statusCode === 429) e = new CommerceError("RATE_LIMITED", "Too many requests");
    else if (error.statusCode >= 400 && error.statusCode < 500) e = new CommerceError("VALIDATION_ERROR", "Bad request");
    else { request.log.error(error); e = new CommerceError("INTERNAL_ERROR", "Something went wrong"); }
    reply.status(e.status).send({ error: { code: e.code, message: e.message, details: e.details } });
  });

  const header = (req: FastifyRequest, name: string) => {
    const v = req.headers[name];
    return typeof v === "string" ? v : "";
  };
  /** Resolves the store from the API key. Secret keys may do everything a public key can. */
  const auth = async (req: FastifyRequest, need: "public" | "secret" = "public"): Promise<string> => {
    const staff = header(req, "x-admin-token");
    if (need === "secret" && staff) {
      const session = await one(pool, "SELECT store_id FROM admin_sessions WHERE token_hash=$1 AND expires_at > now()", [sha256(staff)]);
      return session?.store_id ?? fail("UNAUTHORIZED", "Session is invalid or expired");
    }
    const row = await one(pool, "SELECT store_id, kind FROM api_keys WHERE key_hash=$1 AND revoked_at IS NULL", [sha256(header(req, "x-api-key"))]);
    if (!row) fail("UNAUTHORIZED", "Invalid API key");
    if (need === "secret" && row.kind !== "secret") fail("FORBIDDEN", "A secret key is required");
    return row.store_id;
  };
  const customerOf = async (req: FastifyRequest, storeId: string) => {
    const token = header(req, "x-customer-token");
    return token ? (await customers.sessionCustomer(pool, storeId, token)).id : null;
  };
  const params = <K extends string>(req: FastifyRequest) => req.params as Record<K, string>;
  const page = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0) });
  const strict = { config: { rateLimit: { max: Math.min(10, o.rateLimitMax ?? 10), timeWindow: "1 minute" } } };

  app.get("/health", async () => { await pool.query("SELECT 1"); return { status: "ok" }; });

  app.get("/v1/products", async (req) => catalog.listProducts(pool, await auth(req), catalog.listQuery.parse(req.query)));
  app.get("/v1/products/:id", async (req) => catalog.getProduct(pool, await auth(req), params<"id">(req).id));
  app.get("/v1/categories", async (req) => {
    const storeId = await auth(req);
    return (await many(pool, "SELECT DISTINCT category FROM products WHERE store_id=$1 AND status='active' AND category IS NOT NULL ORDER BY 1", [storeId])).map((r) => r.category);
  });
  app.get("/v1/shipping", async (req) => shippingOptions(pool, await auth(req), z.object({ country: z.string().length(2) }).parse(req.query).country));

  const credentials = z.object({ email: z.email(), password: z.string().min(10).max(200) }).strict();
  app.post("/v1/auth/register", strict, async (req) => {
    const storeId = await auth(req);
    const b = credentials.extend({ name: z.string().min(1).max(200) }).parse(req.body);
    return customers.register(pool, storeId, b.email, b.password, b.name);
  });
  app.post("/v1/auth/login", strict, async (req) => {
    const storeId = await auth(req);
    const b = credentials.parse(req.body);
    return customers.login(pool, storeId, b.email, b.password);
  });
  app.post("/v1/auth/logout", async (req) => {
    const storeId = await auth(req);
    await pool.query("DELETE FROM sessions WHERE store_id=$1 AND token_hash=$2", [storeId, sha256(header(req, "x-customer-token"))]);
    return { ok: true };
  });
  app.get("/v1/customers/me", async (req) => customers.sessionCustomer(pool, await auth(req), header(req, "x-customer-token")));

  app.post("/v1/carts", async (req) => { const s = await auth(req); return cart.createCart(pool, s, await customerOf(req, s)); });
  app.get("/v1/carts/:id", async (req) => {
    const s = await auth(req);
    await cart.requireCart(pool, s, params<"id">(req).id, header(req, "x-cart-token"));
    return cart.readCart(pool, s, params<"id">(req).id);
  });
  app.post("/v1/carts/:id/items", async (req) => {
    const s = await auth(req);
    const body = z.object({ productId: z.string().optional(), variantId: z.string().optional(), quantity: z.number().int().min(1).max(999) })
      .strict().refine((b) => !!b.productId !== !!b.variantId, "Provide exactly one of productId or variantId").parse(req.body);
    return cart.addItem(pool, s, params<"id">(req).id, header(req, "x-cart-token"), body);
  });
  app.patch("/v1/carts/:id/items/:itemId", async (req) => {
    const s = await auth(req);
    const { quantity } = z.object({ quantity: z.number().int().min(1).max(999) }).strict().parse(req.body);
    const p = params<"id" | "itemId">(req);
    return cart.setQuantity(pool, s, p.id, header(req, "x-cart-token"), p.itemId, quantity);
  });
  app.delete("/v1/carts/:id/items/:itemId", async (req) => {
    const s = await auth(req); const p = params<"id" | "itemId">(req);
    return cart.removeItems(pool, s, p.id, header(req, "x-cart-token"), p.itemId);
  });
  app.delete("/v1/carts/:id/items", async (req) => cart.removeItems(pool, await auth(req), params<"id">(req).id, header(req, "x-cart-token")));

  app.post("/v1/checkouts", async (req) => {
    const s = await auth(req);
    return createCheckout(pool, s, header(req, "x-cart-token"), await customerOf(req, s), checkoutInput.parse(req.body));
  });
  app.get("/v1/checkouts/:id", async (req) => getCheckout(pool, await auth(req), params<"id">(req).id, header(req, "x-checkout-token")));
  app.post("/v1/checkouts/:id/cancel", async (req) => {
    const s = await auth(req); const { id } = params<"id">(req); const token = header(req, "x-checkout-token");
    await getCheckout(pool, s, id, token);
    await payments.close(id, "cancelled");
    return getCheckout(pool, s, id, token);
  });
  app.post("/v1/checkouts/:id/payment", async (req) => {
    const s = await auth(req);
    const { provider } = z.object({ provider: z.string() }).strict().parse(req.body);
    return payments.start(s, params<"id">(req).id, header(req, "x-checkout-token"), provider);
  });
  // Asks the provider for the truth; the request body carries no payment claim at all.
  app.post("/v1/checkouts/:id/sync", async (req) => {
    const s = await auth(req); const { id } = params<"id">(req); const token = header(req, "x-checkout-token");
    await getCheckout(pool, s, id, token);
    const p = await one(pool, "SELECT provider, provider_ref FROM payments WHERE checkout_id=$1 AND provider_ref IS NOT NULL ORDER BY created_at DESC LIMIT 1", [id]);
    if (p) await payments.settle(p.provider, p.provider_ref);
    return getCheckout(pool, s, id, token);
  });
  if (mock) {
    app.post("/v1/checkouts/:id/mock-pay", async (req) => {
      const s = await auth(req); const { id } = params<"id">(req);
      await getCheckout(pool, s, id, header(req, "x-checkout-token"));
      const { outcome } = z.object({ outcome: z.enum(["succeeded", "failed"]).default("succeeded") }).parse(req.body ?? {});
      const p = await one(pool, "SELECT provider_ref FROM payments WHERE checkout_id=$1 AND provider='mock' AND status='pending'", [id]);
      if (!p) fail("PAYMENT_FAILED", "Start a mock payment first");
      await mock.complete(p.provider_ref, outcome);
      return { ok: true };
    });
  }

  app.post("/webhooks/:provider", { config: { rateLimit: false } }, async (req) => {
    const provider = payments.provider(params<"provider">(req).provider);
    if (!provider.parseWebhook) fail("NOT_FOUND", "Provider has no webhooks");
    let event;
    try { event = provider.parseWebhook((req as any).rawBody, req.headers); }
    catch { fail("UNAUTHORIZED", "Invalid webhook signature"); }
    if (event) await payments.handleEvent(provider.name, event);
    return { received: true };
  });

  app.get("/v1/orders/mine", async (req) => {
    const s = await auth(req);
    const me = await customers.sessionCustomer(pool, s, header(req, "x-customer-token"));
    const q = page.parse(req.query);
    return orders.listOrders(pool, s, me.id, q.limit, q.offset);
  });
  app.get("/v1/orders/mine/:id", async (req) => {
    const s = await auth(req);
    const me = await customers.sessionCustomer(pool, s, header(req, "x-customer-token"));
    return orders.getOrder(pool, s, params<"id">(req).id, me.id);
  });

  const emailOnly = z.object({ email: z.email() }).strict();
  app.post("/v1/auth/password-reset", strict, async (req) => {
    const s = await auth(req);
    await recovery.requestReset(pool, s, emailOnly.parse(req.body).email);
    return { ok: true };
  });
  app.post("/v1/auth/password-reset/confirm", strict, async (req) => {
    const s = await auth(req);
    const b = z.object({ token: z.string().max(100), password: z.string().min(10).max(200) }).strict().parse(req.body);
    await recovery.confirmReset(pool, s, b.token, b.password);
    return { ok: true };
  });
  app.post("/v1/auth/verify-email", strict, async (req) => {
    const s = await auth(req);
    await recovery.verifyEmail(pool, s, z.object({ token: z.string().max(100) }).strict().parse(req.body).token);
    return { ok: true };
  });

  // ---- Dashboard ----
  for (const [path, file, type] of [["/admin", "index.html", "text/html"], ["/admin/app.js", "app.js", "text/javascript"], ["/admin/style.css", "style.css", "text/css"]] as const) {
    const body = await readFile(new URL(`../admin/${file}`, import.meta.url), "utf8");
    app.get(path, async (_req, reply) => reply.type(`${type}; charset=utf-8`).send(body));
  }
  app.post("/v1/admin/login", strict, async (req) => {
    const b = z.object({ email: z.email(), password: z.string().min(1).max(200) }).strict().parse(req.body);
    return adminLogin(pool, b.email, b.password);
  });
  app.post("/v1/admin/logout", async (req) => {
    await pool.query("DELETE FROM admin_sessions WHERE token_hash=$1", [sha256(header(req, "x-admin-token"))]);
    return { ok: true };
  });

  // ---- Admin (secret key or staff session) ----
  app.get("/v1/admin/stats", async (req) => {
    const s = await auth(req, "secret");
    const totals = await one(pool, `SELECT st.currency,
      (SELECT count(*)::int FROM orders WHERE store_id=st.id AND status<>'cancelled') AS orders,
      (SELECT COALESCE(sum(total),0)::bigint FROM orders WHERE store_id=st.id)
        - (SELECT COALESCE(sum(amount),0)::bigint FROM refunds WHERE store_id=st.id AND status='succeeded') AS "netRevenue",
      (SELECT count(*)::int FROM products WHERE store_id=st.id AND status='active') AS products,
      (SELECT count(*)::int FROM customers WHERE store_id=st.id) AS customers FROM stores st WHERE st.id=$1`, [s]);
    const lowStock = await many(pool, "SELECT sku, on_hand - reserved AS available FROM variants WHERE store_id=$1 AND on_hand - reserved <= 5 ORDER BY 2, 1 LIMIT 20", [s]);
    return { ...totals, lowStock };
  });
  app.get("/v1/admin/coupons", async (req) => many(pool, "SELECT code, type, value, active FROM coupons WHERE store_id=$1 ORDER BY code LIMIT 100", [await auth(req, "secret")]));
  app.patch("/v1/admin/settings", async (req) => {
    const s = await auth(req, "secret");
    const b = z.object({ storefrontUrl: z.url({ protocol: /^https?$/ }) }).strict().parse(req.body);
    await pool.query("UPDATE stores SET storefront_url=$2 WHERE id=$1", [s, b.storefrontUrl]);
    return { ok: true };
  });
  app.get("/v1/admin/products", async (req) => catalog.listProducts(pool, await auth(req, "secret"), catalog.listQuery.parse(req.query), true));
  app.post("/v1/admin/products", async (req) => { const s = await auth(req, "secret"); return catalog.createProduct(pool, s, catalog.productInput.parse(req.body)); });
  app.patch("/v1/admin/products/:id", async (req) => {
    const s = await auth(req, "secret");
    return catalog.updateProduct(pool, s, params<"id">(req).id, catalog.productPatch.parse(req.body), Object.keys(req.body as object));
  });
  app.post("/v1/admin/inventory/:variantId", async (req) => {
    const s = await auth(req, "secret");
    const b = z.object({ delta: z.number().int(), reason: z.string().min(1).max(200) }).strict().parse(req.body);
    return catalog.adjustStock(pool, s, params<"variantId">(req).variantId, b.delta, b.reason);
  });
  app.post("/v1/admin/coupons", async (req) => {
    const s = await auth(req, "secret");
    const b = z.object({ code: z.string().min(1).max(64), type: z.enum(["percent", "fixed", "free_shipping"]), value: z.number().int().min(0),
      minSubtotal: z.number().int().min(0).default(0), maxDiscount: z.number().int().min(0).nullable().default(null),
      usageLimit: z.number().int().min(1).nullable().default(null), expiresAt: z.iso.datetime().nullable().default(null) })
      .strict().refine((v) => v.type !== "percent" || v.value <= 100, "Percent cannot exceed 100").parse(req.body);
    const id = newId("cpn");
    await pool.query("INSERT INTO coupons (id,store_id,code,type,value,min_subtotal,max_discount,usage_limit,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [id, s, b.code.toUpperCase(), b.type, b.value, b.minSubtotal, b.maxDiscount, b.usageLimit, b.expiresAt]);
    return { id };
  });
  app.post("/v1/admin/shipping-methods", async (req) => {
    const s = await auth(req, "secret");
    const b = z.object({ name: z.string().min(1), country: z.string().regex(/^([A-Z]{2}|\*)$/), price: z.number().int().min(0),
      freeOver: z.number().int().min(0).nullable().default(null) }).strict().parse(req.body);
    const id = newId("ship");
    await pool.query("INSERT INTO shipping_methods VALUES ($1,$2,$3,$4,$5,$6)", [id, s, b.name, b.country, b.price, b.freeOver]);
    return { id };
  });
  app.put("/v1/admin/tax-rates", async (req) => {
    const s = await auth(req, "secret");
    const b = z.object({ country: z.string().regex(/^[A-Z]{2}$/), rateBps: z.number().int().min(0).max(10000) }).strict().parse(req.body);
    await pool.query("INSERT INTO tax_rates VALUES ($1,$2,$3) ON CONFLICT (store_id,country) DO UPDATE SET rate_bps=EXCLUDED.rate_bps", [s, b.country, b.rateBps]);
    return { ok: true };
  });
  app.get("/v1/admin/orders", async (req) => { const s = await auth(req, "secret"); const q = page.parse(req.query); return orders.listOrders(pool, s, null, q.limit, q.offset); });
  app.get("/v1/admin/orders/:id", async (req) => orders.getOrder(pool, await auth(req, "secret"), params<"id">(req).id, null));
  app.patch("/v1/admin/orders/:id", async (req) => {
    const s = await auth(req, "secret");
    const b = z.object({ status: z.enum(["processing", "cancelled"]).optional(), fulfillmentStatus: z.enum(["shipped", "delivered"]).optional(),
      trackingNumber: z.string().max(100).optional() }).strict().parse(req.body);
    return orders.updateOrder(pool, s, params<"id">(req).id, b);
  });
  app.post("/v1/admin/payments/:id/refunds", async (req) => {
    const s = await auth(req, "secret");
    const key = header(req, "idempotency-key");
    if (!key) fail("VALIDATION_ERROR", "Idempotency-Key header is required");
    const { amount } = z.object({ amount: z.number().int().positive() }).strict().parse(req.body);
    return payments.refund(s, params<"id">(req).id, amount, key);
  });

  return { app, payments };
}
