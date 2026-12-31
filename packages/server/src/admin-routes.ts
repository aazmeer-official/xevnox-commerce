import { readFile } from "node:fs/promises";
import { z } from "zod";
import { analytics, analyticsQuery, timezone } from "./analytics.js";
import { abandonedCarts } from "./cart.js";
import * as catalog from "./catalog.js";
import { listCustomers } from "./customers.js";
import { audit, createApiKey, many, newId, one, sha256, tx } from "./db.js";
import { fail } from "./errors.js";
import * as events from "./events.js";
import { limitAttempts } from "./limits.js";
import * as orders from "./orders.js";
import { header, page, param, type RouteContext } from "./routes.js";
import * as staff from "./staff.js";
import { storeImage } from "./storage.js";

export async function adminRoutes({ app, pool, payments, plugins, strict, allowPrivateWebhooks }: RouteContext) {
  type Req = Parameters<typeof header>[0];
  /** Every admin route calls this first. It accepts a staff session or a secret API key, then checks the permission. */
  const authorize = async (req: Req, permission: staff.Permission): Promise<{ s: string; actor: string }> => {
    const token = header(req, "x-admin-token");
    let who: { s: string; actor: string; role: staff.Role | "secret_key" };
    if (token) {
      const session = await staff.staffSession(pool, token);
      who = { s: session.storeId, actor: session.email, role: session.role };
    } else {
      const key = await one(pool, "SELECT id, store_id, kind FROM api_keys WHERE key_hash=$1 AND revoked_at IS NULL", [
        sha256(header(req, "x-api-key")),
      ]);
      if (!key) fail("UNAUTHORIZED", "Sign in or provide a secret API key");
      if (key.kind !== "secret") fail("FORBIDDEN", "A secret key is required");
      who = { s: key.store_id, actor: key.id, role: "secret_key" };
    }
    if (!staff.can(who.role, permission)) fail("FORBIDDEN", `This action needs the ${permission} permission`);
    return who;
  };

  // ---- Dashboard files and staff session ----
  for (const [path, file, type] of [
    ["/admin", "index.html", "text/html"],
    ["/admin/app.js", "app.js", "text/javascript"],
    ["/admin/style.css", "style.css", "text/css"],
  ] as const) {
    const body = await readFile(new URL(`../admin/${file}`, import.meta.url), "utf8");
    app.get(path, async (_req, reply) => reply.type(`${type}; charset=utf-8`).send(body));
  }
  app.post("/v1/admin/login", strict, async (req) => {
    const b = z
      .object({ email: z.email(), password: z.string().min(1).max(200) })
      .strict()
      .parse(req.body);
    const attempts = await limitAttempts(pool, "staff-login", [b.email.toLowerCase(), req.ip], 10, 900);
    const result = await staff.adminLogin(pool, b.email, b.password);
    await attempts.clear();
    return result;
  });
  app.post("/v1/admin/logout", async (req) => {
    await pool.query("DELETE FROM admin_sessions WHERE token_hash=$1", [sha256(header(req, "x-admin-token"))]);
    return { ok: true };
  });
  app.get("/v1/admin/me", async (req) => {
    const me = await staff.staffSession(pool, header(req, "x-admin-token"));
    const store = await one(pool, "SELECT name, currency, timezone FROM stores WHERE id=$1", [me.storeId]);
    return { email: me.email, role: me.role, permissions: staff.PERMISSIONS[me.role], store };
  });
  app.post("/v1/admin/me/password", strict, async (req) => {
    const token = header(req, "x-admin-token");
    const me = await staff.staffSession(pool, token);
    const b = z
      .object({ currentPassword: z.string().max(200), newPassword: z.string().max(200) })
      .strict()
      .parse(req.body);
    await staff.changeStaffPassword(pool, me, token, b.currentPassword, b.newPassword);
    return { ok: true };
  });

  // ---- Catalogue and inventory ----
  app.get("/v1/admin/products", async (req) => {
    const { s } = await authorize(req, "catalog:read");
    return catalog.listProducts(pool, s, catalog.listQuery.parse(req.query), true);
  });
  app.get("/v1/admin/products/:id", async (req) => {
    const { s } = await authorize(req, "catalog:read");
    return catalog.getProduct(pool, s, param(req, "id"), true);
  });
  app.post("/v1/admin/products", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.createProduct(pool, s, catalog.productInput.parse(req.body), actor);
  });
  app.patch("/v1/admin/products/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.updateProduct(pool, s, param(req, "id"), catalog.productPatch.parse(req.body), Object.keys(req.body as object), actor);
  });
  app.post("/v1/admin/products/:id/variants", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.addVariant(pool, s, param(req, "id"), catalog.variantInput.parse(req.body), actor);
  });
  app.patch("/v1/admin/variants/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.updateVariant(pool, s, param(req, "id"), catalog.variantPatch.parse(req.body), actor);
  });
  app.post("/v1/admin/media", { bodyLimit: 5 * 1024 * 1024 }, async (req) => {
    await authorize(req, "catalog:write");
    return storeImage(plugins.storage, req.body);
  });
  app.post("/v1/admin/inventory/:variantId", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    const b = z
      .object({ delta: z.number().int().min(-1_000_000).max(1_000_000), reason: z.string().min(1).max(200) })
      .strict()
      .parse(req.body);
    return catalog.adjustStock(pool, s, param(req, "variantId"), b.delta, b.reason, actor);
  });
  app.get("/v1/admin/inventory/:variantId", async (req) => {
    const { s } = await authorize(req, "catalog:read");
    const q = page.parse(req.query);
    return many(
      pool,
      `SELECT delta, reason, reference, created_at AS "createdAt" FROM inventory_transactions WHERE store_id=$1 AND variant_id=$2 ORDER BY id DESC LIMIT $3 OFFSET $4`,
      [s, param(req, "variantId"), q.limit, q.offset],
    );
  });

  // ---- Discounts ----
  app.get("/v1/admin/coupons", async (req) => {
    const { s } = await authorize(req, "catalog:read");
    return many(
      pool,
      `SELECT id, code, title, automatic, type, value, min_subtotal AS "minSubtotal", max_discount AS "maxDiscount", usage_limit AS "usageLimit", per_customer_limit AS "perCustomerLimit",
      starts_at AS "startsAt", expires_at AS "expiresAt", category, tag, active, (SELECT count(*)::int FROM checkouts k WHERE k.coupon_id=c.id AND k.status='completed') AS used FROM coupons c WHERE store_id=$1 ORDER BY created_at DESC, id LIMIT 200`,
      [s],
    );
  });
  const nullable = z.number().int().min(1).nullable().default(null);
  const date = z.iso.datetime({ offset: true }).nullable().default(null);
  const couponInput = z
    .object({
      code: z.string().trim().min(1).max(64).optional(),
      title: z.string().max(100).default(""),
      automatic: z.boolean().default(false),
      type: z.enum(["percent", "fixed", "free_shipping"]),
      value: z.number().int().min(0).max(1_000_000_000).default(0),
      minSubtotal: z.number().int().min(0).default(0),
      maxDiscount: z.number().int().min(0).nullable().default(null),
      usageLimit: nullable,
      perCustomerLimit: nullable,
      startsAt: date,
      expiresAt: date,
      category: z.string().max(100).nullable().default(null),
      tag: z.string().max(50).nullable().default(null),
    })
    .strict()
    .refine((v) => v.type !== "percent" || v.value <= 100, "Percent cannot exceed 100")
    .refine((v) => v.automatic !== !!v.code, "Give a code, or set automatic without a code")
    .refine((v) => !v.automatic || !!v.title, "Automatic promotions need a title")
    .refine((v) => !v.automatic || (v.usageLimit === null && v.perCustomerLimit === null), "Automatic promotions cannot have usage limits");
  app.post("/v1/admin/coupons", async (req) => {
    const { s, actor } = await authorize(req, "discounts:write");
    const b = couponInput.parse(req.body);
    const id = newId("cpn");
    const code = b.code?.toUpperCase() ?? null;
    await tx(pool, async (c) => {
      await c.query(
        `INSERT INTO coupons (id,store_id,code,title,automatic,type,value,min_subtotal,max_discount,usage_limit,per_customer_limit,starts_at,expires_at,category,tag)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          id,
          s,
          code,
          b.title,
          b.automatic,
          b.type,
          b.value,
          b.minSubtotal,
          b.maxDiscount,
          b.usageLimit,
          b.perCustomerLimit,
          b.startsAt,
          b.expiresAt,
          b.category,
          b.tag,
        ],
      );
      await audit(c, s, actor, "coupon.created", id, { code, type: b.type, value: b.value });
      await events.emit(c, s, "coupon.created", { coupon: { id, ...b, code } });
    });
    return { id };
  });
  app.patch("/v1/admin/coupons/:id", async (req) => {
    const { s, actor } = await authorize(req, "discounts:write");
    const b = z
      .object({ active: z.boolean(), expiresAt: z.iso.datetime({ offset: true }).nullable() })
      .partial()
      .strict()
      .parse(req.body);
    const res = await pool.query(
      "UPDATE coupons SET active=COALESCE($3,active), expires_at=CASE WHEN $4 THEN $5::timestamptz ELSE expires_at END WHERE store_id=$1 AND id=$2",
      [s, param(req, "id"), b.active ?? null, b.expiresAt !== undefined, b.expiresAt ?? null],
    );
    if (!res.rowCount) fail("NOT_FOUND", "Coupon not found");
    await audit(pool, s, actor, "coupon.updated", param(req, "id"), b);
    return { ok: true };
  });

  // ---- Orders, shipments, refunds ----
  app.get("/v1/admin/orders", async (req) => {
    const { s } = await authorize(req, "orders:read");
    return orders.listOrders(pool, s, page.extend({ status: z.string().optional() }).parse(req.query));
  });
  app.get("/v1/admin/orders/:id", async (req) => {
    const { s } = await authorize(req, "orders:read");
    return orders.getOrder(pool, s, param(req, "id"), null);
  });
  app.patch("/v1/admin/orders/:id", async (req) => {
    const b = z
      .object({
        status: z.enum(["processing", "cancelled"]).optional(),
        fulfillmentStatus: z.enum(["shipped", "delivered"]).optional(),
        trackingNumber: z.string().max(100).optional(),
      })
      .strict()
      .refine((v) => !!v.status !== !!v.fulfillmentStatus, "Send either status or fulfillmentStatus")
      .parse(req.body);
    const { s, actor } = await authorize(req, b.status === "cancelled" ? "orders:cancel" : "orders:fulfil");
    const id = param(req, "id");
    if (b.status === "cancelled") return payments.cancelOrder(s, id, actor);
    if (b.status === "processing") return orders.markProcessing(pool, s, id, actor);
    if (b.fulfillmentStatus === "shipped") return orders.createShipment(pool, s, id, { trackingNumber: b.trackingNumber }, actor);
    return orders.updateShipment(pool, s, id, { status: "delivered", trackingNumber: b.trackingNumber }, actor);
  });
  app.post("/v1/admin/orders/:id/shipment", async (req) => {
    const { s, actor } = await authorize(req, "orders:fulfil");
    return orders.createShipment(pool, s, param(req, "id"), orders.shipmentInput.parse(req.body ?? {}), actor);
  });
  app.patch("/v1/admin/orders/:id/shipment", async (req) => {
    const { s, actor } = await authorize(req, "orders:fulfil");
    return orders.updateShipment(pool, s, param(req, "id"), orders.shipmentPatch.parse(req.body), actor);
  });
  app.post("/v1/admin/payments/:id/refunds", async (req) => {
    const { s, actor } = await authorize(req, "refunds:write");
    const key = header(req, "idempotency-key");
    if (!key || key.length > 200) fail("VALIDATION_ERROR", "Idempotency-Key header is required");
    if (/^(cancel|oversold|external)_/.test(key)) fail("VALIDATION_ERROR", "Idempotency-Key uses a reserved prefix");
    const { amount } = z.object({ amount: z.number().int().positive() }).strict().parse(req.body);
    return payments.refund(s, param(req, "id"), amount, key, actor);
  });

  // ---- Customers and analytics ----
  app.get("/v1/admin/customers", async (req) => {
    const { s } = await authorize(req, "customers:read");
    return listCustomers(pool, s, page.extend({ search: z.string().max(100).optional() }).parse(req.query));
  });
  app.get("/v1/admin/carts/abandoned", async (req) => {
    const { s } = await authorize(req, "customers:read");
    const q = z
      .object({
        idleHours: z.coerce.number().int().min(1).max(720).default(24),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);
    return abandonedCarts(pool, s, q.idleHours, q.limit);
  });
  app.get("/v1/admin/analytics", async (req) => {
    const { s } = await authorize(req, "analytics:read");
    return analytics(pool, s, analyticsQuery.parse(req.query));
  });

  // ---- Settings ----
  app.get("/v1/admin/settings", async (req) => {
    const { s } = await authorize(req, "settings:write");
    const store = await one(
      pool,
      `SELECT name, currency, timezone, tax_inclusive AS "taxInclusive", storefront_url AS "storefrontUrl", low_stock_threshold AS "lowStockThreshold" FROM stores WHERE id=$1`,
      [s],
    );
    const shippingMethods = await many(
      pool,
      `SELECT id, name, country, price, price_per_kg AS "pricePerKg", max_weight_grams AS "maxWeightGrams", free_over AS "freeOver", active FROM shipping_methods WHERE store_id=$1 ORDER BY country, price`,
      [s],
    );
    const taxRates = await many(pool, `SELECT country, rate_bps AS "rateBps" FROM tax_rates WHERE store_id=$1 ORDER BY country`, [s]);
    return { store, shippingMethods, taxRates, plugins: plugins.loaded, paymentProviders: payments.available() };
  });
  app.patch("/v1/admin/settings", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z
      .object({
        name: z.string().min(1).max(200),
        storefrontUrl: z.url({ protocol: /^https?$/ }),
        timezone,
        lowStockThreshold: z.number().int().min(0).max(1_000_000),
      })
      .partial()
      .strict()
      .parse(req.body);
    await pool.query(
      "UPDATE stores SET name=COALESCE($2,name), storefront_url=COALESCE($3,storefront_url), timezone=COALESCE($4,timezone), low_stock_threshold=COALESCE($5,low_stock_threshold) WHERE id=$1",
      [s, b.name ?? null, b.storefrontUrl ?? null, b.timezone ?? null, b.lowStockThreshold ?? null],
    );
    await audit(pool, s, actor, "settings.updated", s, b);
    return { ok: true };
  });
  const countryOrAny = z.string().regex(/^([A-Z]{2}|\*)$/);
  app.post("/v1/admin/shipping-methods", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z
      .object({
        name: z.string().min(1).max(100),
        country: countryOrAny,
        price: z.number().int().min(0),
        pricePerKg: z.number().int().min(0).default(0),
        maxWeightGrams: z.number().int().min(1).nullable().default(null),
        freeOver: z.number().int().min(0).nullable().default(null),
      })
      .strict()
      .parse(req.body);
    const id = newId("ship");
    await pool.query(
      "INSERT INTO shipping_methods (id,store_id,name,country,price,free_over,price_per_kg,max_weight_grams) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, s, b.name, b.country, b.price, b.freeOver, b.pricePerKg, b.maxWeightGrams],
    );
    await audit(pool, s, actor, "shipping_method.created", id, b);
    return { id };
  });
  app.patch("/v1/admin/shipping-methods/:id", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const { active } = z.object({ active: z.boolean() }).strict().parse(req.body);
    const res = await pool.query("UPDATE shipping_methods SET active=$3 WHERE store_id=$1 AND id=$2", [s, param(req, "id"), active]);
    if (!res.rowCount) fail("NOT_FOUND", "Shipping method not found");
    await audit(pool, s, actor, "shipping_method.updated", param(req, "id"), { active });
    return { ok: true };
  });
  app.put("/v1/admin/tax-rates", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z
      .object({ country: z.string().regex(/^[A-Z]{2}$/), rateBps: z.number().int().min(0).max(10000) })
      .strict()
      .parse(req.body);
    await pool.query("INSERT INTO tax_rates VALUES ($1,$2,$3) ON CONFLICT (store_id,country) DO UPDATE SET rate_bps=EXCLUDED.rate_bps", [
      s,
      b.country,
      b.rateBps,
    ]);
    await audit(pool, s, actor, "tax_rate.updated", b.country, { rateBps: b.rateBps });
    return { ok: true };
  });

  // ---- Outgoing webhooks ----
  app.get("/v1/admin/webhooks", async (req) => {
    const { s } = await authorize(req, "webhooks:write");
    return { endpoints: await events.listEndpoints(pool, s), eventTypes: events.EVENT_TYPES };
  });
  app.post("/v1/admin/webhooks", async (req) => {
    const { s, actor } = await authorize(req, "webhooks:write");
    const b = z
      .object({ url: z.url({ protocol: /^https?$/ }).max(2000), events: z.array(z.enum(events.EVENT_TYPES)).min(1) })
      .strict()
      .parse(req.body);
    const endpoint = await events.createEndpoint(pool, s, b.url, b.events, allowPrivateWebhooks);
    await audit(pool, s, actor, "webhook.created", endpoint.id, { url: b.url, events: b.events });
    return endpoint;
  });
  app.patch("/v1/admin/webhooks/:id", async (req) => {
    const { s, actor } = await authorize(req, "webhooks:write");
    const { active } = z.object({ active: z.boolean() }).strict().parse(req.body);
    const res = await pool.query("UPDATE webhook_endpoints SET active=$3 WHERE store_id=$1 AND id=$2", [s, param(req, "id"), active]);
    if (!res.rowCount) fail("NOT_FOUND", "Webhook not found");
    await audit(pool, s, actor, "webhook.updated", param(req, "id"), { active });
    return { ok: true };
  });
  app.delete("/v1/admin/webhooks/:id", async (req) => {
    const { s, actor } = await authorize(req, "webhooks:write");
    const res = await pool.query("DELETE FROM webhook_endpoints WHERE store_id=$1 AND id=$2", [s, param(req, "id")]);
    if (!res.rowCount) fail("NOT_FOUND", "Webhook not found");
    await audit(pool, s, actor, "webhook.deleted", param(req, "id"));
    return { ok: true };
  });
  app.get("/v1/admin/webhook-deliveries", async (req) => {
    const { s } = await authorize(req, "webhooks:write");
    return events.listDeliveries(
      pool,
      s,
      page.extend({ endpointId: z.string().optional(), status: z.enum(["pending", "delivered", "failed"]).optional() }).parse(req.query),
    );
  });
  app.post("/v1/admin/webhook-deliveries/:id/replay", async (req) => {
    const { s, actor } = await authorize(req, "webhooks:write");
    await events.replayDelivery(pool, s, param(req, "id"));
    await audit(pool, s, actor, "webhook.replayed", param(req, "id"));
    return { ok: true };
  });

  // ---- Staff, API keys, audit trail ----
  const role = z.enum(staff.ROLES);
  app.get("/v1/admin/staff", async (req) => staff.listStaff(pool, (await authorize(req, "staff:write")).s));
  app.post("/v1/admin/staff", async (req) => {
    const { s, actor } = await authorize(req, "staff:write");
    const b = z
      .object({ email: z.email(), password: z.string().max(200), role })
      .strict()
      .parse(req.body);
    return { id: await staff.createAdminUser(pool, s, b.email, b.password, b.role, actor) };
  });
  app.patch("/v1/admin/staff/:id", async (req) => {
    const { s, actor } = await authorize(req, "staff:write");
    await staff.changeStaff(pool, s, param(req, "id"), z.object({ role }).strict().parse(req.body).role, actor);
    return { ok: true };
  });
  app.delete("/v1/admin/staff/:id", async (req) => {
    const { s, actor } = await authorize(req, "staff:write");
    await staff.changeStaff(pool, s, param(req, "id"), null, actor);
    return { ok: true };
  });
  app.get("/v1/admin/api-keys", async (req) => {
    const { s } = await authorize(req, "keys:write");
    return many(
      pool,
      `SELECT id, name, kind, hint, created_at AS "createdAt", revoked_at AS "revokedAt" FROM api_keys WHERE store_id=$1 ORDER BY created_at DESC, id`,
      [s],
    );
  });
  app.post("/v1/admin/api-keys", async (req) => {
    const { s, actor } = await authorize(req, "keys:write");
    const b = z
      .object({ kind: z.enum(["public", "secret"]), name: z.string().min(1).max(100) })
      .strict()
      .parse(req.body);
    const key = await createApiKey(pool, s, b.kind, b.name);
    await audit(pool, s, actor, "api_key.created", key.id, b);
    return key;
  });
  app.post("/v1/admin/api-keys/:id/revoke", async (req) => {
    const { s, actor } = await authorize(req, "keys:write");
    const res = await pool.query("UPDATE api_keys SET revoked_at=now() WHERE store_id=$1 AND id=$2 AND revoked_at IS NULL", [
      s,
      param(req, "id"),
    ]);
    if (!res.rowCount) fail("NOT_FOUND", "Key not found or already revoked");
    await audit(pool, s, actor, "api_key.revoked", param(req, "id"));
    return { ok: true };
  });
  app.get("/v1/admin/audit", async (req) => {
    const { s } = await authorize(req, "audit:read");
    const q = page.parse(req.query);
    return many(
      pool,
      `SELECT id, actor, action, target, data, created_at AS "createdAt" FROM audit_logs WHERE store_id=$1 ORDER BY id DESC LIMIT $2 OFFSET $3`,
      [s, q.limit, q.offset],
    );
  });
}
