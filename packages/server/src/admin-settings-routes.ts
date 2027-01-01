import { z } from "zod";
import type { Actor, Authorize } from "./admin-routes.js";
import { timezone } from "./analytics.js";
import { audit, createApiKey, many, newId, one, type Q, tx } from "./db.js";
import { alertStore, listEmails } from "./email.js";
import { fail } from "./errors.js";
import * as events from "./events.js";
import { page, param, type RouteContext } from "./routes.js";
import * as staff from "./staff.js";

export function adminSettingsRoutes({ app, pool, payments, plugins, allowPrivateWebhooks }: RouteContext, authorize: Authorize) {
  // ---- The store ----
  const url = z.url({ protocol: /^https?$/ }).max(2000);
  const countries = z
    .array(z.string().regex(/^([A-Z]{2}|\*)$/))
    .min(1)
    .max(250);
  app.get("/v1/admin/settings", async (req) => {
    const { s } = await authorize(req, "settings:write");
    const store = await one(
      pool,
      `SELECT name, currency, timezone, status, tax_inclusive AS "taxInclusive", storefront_url AS "storefrontUrl", low_stock_threshold AS "lowStockThreshold", low_stock_alerts AS "lowStockAlerts", alert_email AS "alertEmail",
      payment_return_url AS "paymentReturnUrl", invoice_details AS "invoiceDetails", return_window_days AS "returnWindowDays", reviews_need_approval AS "reviewsNeedApproval", gift_card_valid_days AS "giftCardValidDays", bank_transfer AS "bankTransfer", cash_on_delivery AS "cashOnDelivery" FROM stores WHERE id=$1`,
      [s],
    );
    const shippingZones = await many(
      pool,
      `SELECT id, name, countries, regions, fallback FROM shipping_zones WHERE store_id=$1 ORDER BY fallback, name`,
      [s],
    );
    const shippingMethods = await many(
      pool,
      `SELECT m.id, m.name, m.zone_id AS "zoneId", z.name AS zone, array_to_string(z.countries,', ') AS country, m.price, m.price_per_kg AS "pricePerKg", m.max_weight_grams AS "maxWeightGrams", m.free_over AS "freeOver", m.active
      FROM shipping_methods m JOIN shipping_zones z ON z.id=m.zone_id WHERE m.store_id=$1 ORDER BY z.fallback, z.name, m.price, m.id`,
      [s],
    );
    const taxRates = await many(
      pool,
      `SELECT country, region, tax_class AS "taxClass", name, rate_bps AS "rateBps", applies_to_shipping AS "appliesToShipping" FROM tax_rates WHERE store_id=$1 ORDER BY country, region, tax_class`,
      [s],
    );
    return {
      store,
      shippingZones,
      shippingMethods,
      taxRates,
      plugins: await plugins.list(pool, s),
      paymentProviders: (await payments.offered(s)).map((p) => p.name),
    };
  });
  const cash = z
    .object({
      maxAmount: z.number().int().positive().optional(),
      countries: z
        .array(z.string().regex(/^[A-Z]{2}$/))
        .min(1)
        .max(250)
        .optional(),
      maxOpenOrders: z.number().int().min(1).max(1000).default(3),
    })
    .strict();
  const bank = z
    .object({
      bankName: z.string().trim().min(2).max(100),
      accountTitle: z.string().trim().min(2).max(100),
      iban: z.string().trim().min(5).max(40),
      instructions: z.string().max(500).optional(),
      holdHours: z.number().int().min(1).max(336).default(48),
    })
    .strict();
  app.patch("/v1/admin/settings", async (req) => {
    const who = await authorize(req, "settings:write");
    const { s, actor, person } = who;
    const b = z
      .object({
        name: z.string().min(1).max(200),
        storefrontUrl: url,
        timezone,
        lowStockThreshold: z.number().int().min(0).max(1_000_000),
        lowStockAlerts: z.boolean(),
        alertEmail: z.email().nullable(),
        paymentReturnUrl: url.nullable(),
        invoiceDetails: z.string().max(2000),
        returnWindowDays: z.number().int().min(0).max(365),
        reviewsNeedApproval: z.boolean(),
        giftCardValidDays: z.number().int().min(30).max(3650).nullable(),
        bankTransfer: bank.nullable(),
        cashOnDelivery: cash.nullable(),
      })
      .partial()
      .strict()
      .parse(req.body);
    // These decide where money, customers and warnings go.
    if (["storefrontUrl", "alertEmail", "paymentReturnUrl", "bankTransfer", "cashOnDelivery"].some((f) => f in b))
      staff.assertConfirmed(who);
    // Whoever changes the account number receives the customers' money, so a server key is not enough and the store is told.
    if (b.bankTransfer !== undefined && !person) fail("FORBIDDEN", "Bank details can only be changed by a signed-in member of staff");
    // Password reset links point to this address. A leaked server key must not be able to redirect them.
    if (b.storefrontUrl !== undefined && !person) {
      const now = (await one(pool, "SELECT storefront_url FROM stores WHERE id=$1", [s]))!.storefront_url;
      if (now && now !== b.storefrontUrl) fail("FORBIDDEN", "The address of the shop can only be changed by a signed-in member of staff");
    }
    const column: Record<keyof typeof b, string> = {
      name: "name",
      storefrontUrl: "storefront_url",
      timezone: "timezone",
      lowStockThreshold: "low_stock_threshold",
      lowStockAlerts: "low_stock_alerts",
      alertEmail: "alert_email",
      paymentReturnUrl: "payment_return_url",
      invoiceDetails: "invoice_details",
      returnWindowDays: "return_window_days",
      reviewsNeedApproval: "reviews_need_approval",
      giftCardValidDays: "gift_card_valid_days",
      bankTransfer: "bank_transfer",
      cashOnDelivery: "cash_on_delivery",
    };
    const fields = Object.keys(b) as (keyof typeof b)[];
    await tx(pool, async (c) => {
      if (b.bankTransfer !== undefined)
        await alertStore(
          c,
          s,
          "payment_review",
          {
            text: `${actor} ${b.bankTransfer ? "changed the bank details that customers pay to" : "switched off bank transfers"}. If you did not expect this, sign in and check them now.`,
          },
          `bank:${newId("n")}`,
        );
      if (fields.length)
        await c.query(`UPDATE stores SET ${fields.map((f, i) => `${column[f]}=$${i + 2}`).join(",")} WHERE id=$1`, [
          s,
          ...fields.map((f) => b[f]),
        ]);
      await audit(c, s, actor, "settings.updated", s, b);
    });
    return { ok: true };
  });

  // ---- Shipping ----
  const zoneFields = {
    name: z.string().trim().min(1).max(100),
    countries,
    regions: z.array(z.string().trim().min(1).max(100)).max(200),
    fallback: z.boolean(),
  };
  app.post("/v1/admin/shipping-zones", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z
      .object({ ...zoneFields, regions: zoneFields.regions.default([]), fallback: z.boolean().default(false) })
      .strict()
      .parse(req.body);
    const id = newId("zone");
    await pool.query("INSERT INTO shipping_zones (id,store_id,name,countries,regions,fallback) VALUES ($1,$2,$3,$4,$5,$6)", [
      id,
      s,
      b.name,
      b.countries,
      b.regions,
      b.fallback,
    ]);
    await audit(pool, s, actor, "shipping_zone.created", id, b);
    return { id };
  });
  app.patch("/v1/admin/shipping-zones/:id", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z.object(zoneFields).partial().strict().parse(req.body);
    const res = await pool.query(
      "UPDATE shipping_zones SET name=COALESCE($3,name), countries=COALESCE($4,countries), regions=COALESCE($5,regions), fallback=COALESCE($6,fallback) WHERE store_id=$1 AND id=$2",
      [s, param(req, "id"), b.name ?? null, b.countries ?? null, b.regions ?? null, b.fallback ?? null],
    );
    if (!res.rowCount) fail("NOT_FOUND", "Shipping zone not found");
    await audit(pool, s, actor, "shipping_zone.updated", param(req, "id"), b);
    return { ok: true };
  });
  app.delete("/v1/admin/shipping-zones/:id", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    if (await one(pool, "SELECT 1 FROM shipping_methods WHERE store_id=$1 AND zone_id=$2 LIMIT 1", [s, param(req, "id")]))
      fail("CONFLICT", "Delete or move the shipping methods of this zone first");
    const res = await pool.query("DELETE FROM shipping_zones WHERE store_id=$1 AND id=$2", [s, param(req, "id")]);
    if (!res.rowCount) fail("NOT_FOUND", "Shipping zone not found");
    await audit(pool, s, actor, "shipping_zone.deleted", param(req, "id"));
    return { ok: true };
  });
  /** A single country can be given instead of a zone. It then gets a zone of its own, or the one it already has. */
  const zoneFor = async (q: Q, s: string, country: string): Promise<string> => {
    const own = await one(
      q,
      "SELECT id FROM shipping_zones WHERE store_id=$1 AND countries=ARRAY[$2] AND cardinality(regions)=0 AND NOT fallback ORDER BY created_at LIMIT 1",
      [s, country],
    );
    return (
      own?.id ??
      (
        await one(q, "INSERT INTO shipping_zones (id,store_id,name,countries) VALUES ($1,$2,$3,ARRAY[$4]) RETURNING id", [
          newId("zone"),
          s,
          country === "*" ? "Everywhere" : country,
          country,
        ])
      ).id
    );
  };
  const methodFields = {
    name: z.string().trim().min(1).max(100),
    zoneId: z.string(),
    price: z.number().int().min(0),
    pricePerKg: z.number().int().min(0),
    maxWeightGrams: z.number().int().min(1).nullable(),
    freeOver: z.number().int().min(0).nullable(),
    active: z.boolean(),
  };
  const ownZone = async (q: Q, s: string, id: string) => {
    if (!(await one(q, "SELECT 1 FROM shipping_zones WHERE store_id=$1 AND id=$2", [s, id]))) fail("NOT_FOUND", "Shipping zone not found");
    return id;
  };
  app.post("/v1/admin/shipping-methods", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z
      .object({
        ...methodFields,
        zoneId: z.string().optional(),
        country: z
          .string()
          .regex(/^([A-Z]{2}|\*)$/)
          .optional(),
        pricePerKg: methodFields.pricePerKg.default(0),
        maxWeightGrams: methodFields.maxWeightGrams.default(null),
        freeOver: methodFields.freeOver.default(null),
        active: z.boolean().default(true),
      })
      .strict()
      .refine((v) => !!v.zoneId !== !!v.country, "Give either a zone or a country")
      .parse(req.body);
    const id = newId("ship");
    await tx(pool, async (c) => {
      const zoneId = b.zoneId ? await ownZone(c, s, b.zoneId) : await zoneFor(c, s, b.country!);
      await c.query(
        "INSERT INTO shipping_methods (id,store_id,name,zone_id,price,free_over,price_per_kg,max_weight_grams,active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [id, s, b.name, zoneId, b.price, b.freeOver, b.pricePerKg, b.maxWeightGrams, b.active],
      );
      await audit(c, s, actor, "shipping_method.created", id, b);
    });
    return { id };
  });
  app.patch("/v1/admin/shipping-methods/:id", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z.object(methodFields).partial().strict().parse(req.body);
    const column = {
      name: "name",
      zoneId: "zone_id",
      price: "price",
      pricePerKg: "price_per_kg",
      maxWeightGrams: "max_weight_grams",
      freeOver: "free_over",
      active: "active",
    } as const;
    const fields = Object.keys(b) as (keyof typeof b)[];
    if (b.zoneId) await ownZone(pool, s, b.zoneId);
    if (!fields.length) fail("VALIDATION_ERROR", "Nothing to change");
    const res = await pool.query(
      `UPDATE shipping_methods SET ${fields.map((f, i) => `${column[f]}=$${i + 3}`).join(",")} WHERE store_id=$1 AND id=$2`,
      [s, param(req, "id"), ...fields.map((f) => b[f])],
    );
    if (!res.rowCount) fail("NOT_FOUND", "Shipping method not found");
    await audit(pool, s, actor, "shipping_method.updated", param(req, "id"), b);
    return { ok: true };
  });
  app.delete("/v1/admin/shipping-methods/:id", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const res = await pool.query("DELETE FROM shipping_methods WHERE store_id=$1 AND id=$2", [s, param(req, "id")]);
    if (!res.rowCount) fail("NOT_FOUND", "Shipping method not found");
    await audit(pool, s, actor, "shipping_method.deleted", param(req, "id"));
    return { ok: true };
  });

  // ---- Taxes ----
  const taxKey = {
    country: z.string().regex(/^[A-Z]{2}$/),
    region: z.string().trim().max(100).default(""),
    taxClass: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .default("standard"),
  };
  app.put("/v1/admin/tax-rates", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z
      .object({
        ...taxKey,
        name: z.string().trim().min(1).max(100).default("Tax"),
        rateBps: z.number().int().min(0).max(10000),
        appliesToShipping: z.boolean().default(false),
      })
      .strict()
      .parse(req.body);
    await pool.query(
      `INSERT INTO tax_rates (store_id,country,region,tax_class,name,rate_bps,applies_to_shipping) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (store_id,country,region,tax_class) DO UPDATE SET name=EXCLUDED.name, rate_bps=EXCLUDED.rate_bps, applies_to_shipping=EXCLUDED.applies_to_shipping`,
      [s, b.country, b.region, b.taxClass, b.name, b.rateBps, b.appliesToShipping],
    );
    await audit(pool, s, actor, "tax_rate.updated", b.country, b);
    return { ok: true };
  });
  app.delete("/v1/admin/tax-rates", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z.object(taxKey).parse(req.query);
    const res = await pool.query("DELETE FROM tax_rates WHERE store_id=$1 AND country=$2 AND region=$3 AND tax_class=$4", [
      s,
      b.country,
      b.region,
      b.taxClass,
    ]);
    if (!res.rowCount) fail("NOT_FOUND", "Tax rate not found");
    await audit(pool, s, actor, "tax_rate.deleted", b.country, b);
    return { ok: true };
  });

  // ---- Plugins ----
  app.get("/v1/admin/plugins", async (req) => plugins.list(pool, (await authorize(req, "plugins:write")).s));
  app.patch("/v1/admin/plugins/:name", async (req) => {
    const { s, actor } = await authorize(req, "plugins:write");
    await plugins.setEnabled(pool, s, param(req, "name"), z.object({ enabled: z.boolean() }).strict().parse(req.body).enabled, actor);
    return { ok: true };
  });

  // ---- Outgoing webhooks ----
  const types = z.array(z.enum(events.EVENT_TYPES)).min(1);
  app.get("/v1/admin/webhooks", async (req) => {
    const { s } = await authorize(req, "webhooks:write");
    return { endpoints: await events.listEndpoints(pool, s), eventTypes: events.EVENT_TYPES, version: events.EVENT_VERSION };
  });
  const mayReceive = (who: Actor, list: readonly string[]) => staff.assertCovers(who.permissions, list.map(events.eventPermission));
  /** Moving a webhook to another address, or getting its secret, needs the same rights as setting it up. */
  const mayTakeOver = async (who: Actor, id: string) => {
    const w = await one(pool, "SELECT events FROM webhook_endpoints WHERE store_id=$1 AND id=$2", [who.s, id]);
    mayReceive(who, (w ?? fail("NOT_FOUND", "Webhook not found")).events);
  };
  app.post("/v1/admin/webhooks", async (req) => {
    const who = await authorize(req, "webhooks:write");
    const { s, actor } = who;
    const b = z.object({ url, events: types }).strict().parse(req.body);
    mayReceive(who, b.events);
    const endpoint = await events.createEndpoint(pool, s, b.url, b.events, allowPrivateWebhooks);
    await audit(pool, s, actor, "webhook.created", endpoint.id, { url: b.url, events: b.events });
    return endpoint;
  });
  app.patch("/v1/admin/webhooks/:id", async (req) => {
    const who = await authorize(req, "webhooks:write");
    const { s, actor } = who;
    const b = z.object({ active: z.boolean(), url, events: types }).partial().strict().parse(req.body);
    if (b.url) await mayTakeOver(who, param(req, "id"));
    if (b.events) mayReceive(who, b.events);
    await events.updateEndpoint(pool, s, param(req, "id"), b, allowPrivateWebhooks);
    await audit(pool, s, actor, "webhook.updated", param(req, "id"), b);
    return { ok: true };
  });
  app.post("/v1/admin/webhooks/:id/rotate-secret", async (req) => {
    const who = await authorize(req, "webhooks:write");
    const { s, actor } = who;
    await mayTakeOver(who, param(req, "id"));
    const result = await events.rotateSecret(pool, s, param(req, "id"));
    await audit(pool, s, actor, "webhook.secret_rotated", param(req, "id"));
    return result;
  });
  app.post("/v1/admin/webhooks/:id/test", async (req) => {
    const { s, actor } = await authorize(req, "webhooks:write");
    const result = await events.testEndpoint(pool, s, param(req, "id"));
    await audit(pool, s, actor, "webhook.tested", param(req, "id"));
    return result;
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

  // ---- Staff, roles, API keys, audit trail ----
  const by = (who: Awaited<ReturnType<Authorize>>) => ({ name: who.actor, permissions: who.permissions });
  const role = z.string().min(1).max(40);
  app.get("/v1/admin/staff", async (req) => staff.listStaff(pool, (await authorize(req, "staff:write")).s));
  app.post("/v1/admin/staff", async (req) => {
    const who = await authorize(req, "staff:write");
    const b = z
      .object({ email: z.email(), password: z.string().max(200), role })
      .strict()
      .parse(req.body);
    return { id: await staff.createAdminUser(pool, who.s, b.email, b.password, b.role, by(who)) };
  });
  app.patch("/v1/admin/staff/:id", async (req) => {
    const who = await authorize(req, "staff:write");
    await staff.changeStaff(pool, who.s, param(req, "id"), z.object({ role }).strict().parse(req.body).role, by(who));
    return { ok: true };
  });
  app.delete("/v1/admin/staff/:id", async (req) => {
    const who = await authorize(req, "staff:write");
    await staff.changeStaff(pool, who.s, param(req, "id"), null, by(who));
    return { ok: true };
  });
  app.post("/v1/admin/staff/:id/mfa/reset", async (req) => {
    const who = await authorize(req, "staff:write");
    await staff.resetMfa(pool, who.s, param(req, "id"), by(who));
    return { ok: true };
  });
  app.get("/v1/admin/roles", async (req) => ({
    roles: await staff.listRoles(pool, (await authorize(req, "staff:write")).s),
    permissions: staff.PERMISSION_LIST,
  }));
  app.put("/v1/admin/roles/:name", async (req) => {
    const who = await authorize(req, "staff:write");
    await staff.saveRole(pool, who.s, staff.roleInput.parse({ ...(req.body as object), name: param(req, "name") }), by(who));
    return { ok: true };
  });
  app.delete("/v1/admin/roles/:name", async (req) => {
    const { s, actor } = await authorize(req, "staff:write");
    await staff.deleteRole(pool, s, param(req, "name"), actor);
    return { ok: true };
  });
  app.get("/v1/admin/api-keys", async (req) => {
    const { s } = await authorize(req, "keys:write");
    return many(
      pool,
      `SELECT id, name, kind, hint, permissions, expires_at AS "expiresAt", last_used_at AS "lastUsedAt", created_at AS "createdAt", revoked_at AS "revokedAt" FROM api_keys WHERE store_id=$1 ORDER BY created_at DESC, id`,
      [s],
    );
  });
  app.post("/v1/admin/api-keys", async (req) => {
    const { s, actor, permissions } = await authorize(req, "keys:write");
    const b = z
      .object({
        kind: z.enum(["public", "secret"]),
        name: z.string().min(1).max(100),
        permissions: z.array(z.enum(staff.PERMISSION_LIST)).min(1).optional(),
        expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
      })
      .strict()
      .refine((v) => v.kind === "secret" || !v.permissions, "A public key has no permissions")
      .refine((v) => !v.permissions?.some((p) => !staff.can("secret_key", p)), "A key can never manage staff or keys")
      .refine((v) => !v.expiresAt || Date.parse(v.expiresAt) > Date.now(), "The end must be in the future")
      .parse(req.body);
    // Nobody gets more out of a key than they may do themselves.
    if (b.kind === "secret") staff.assertCovers(permissions, b.permissions ?? staff.PERMISSIONS.secret_key);
    const key = await createApiKey(pool, s, b.kind, b.name, b);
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
    const q = page
      .extend({ action: z.string().max(100).optional(), actor: z.string().max(200).optional(), target: z.string().max(200).optional() })
      .parse(req.query);
    return many(
      pool,
      `SELECT id, actor, action, target, data, created_at AS "createdAt" FROM audit_logs WHERE store_id=$1 AND ($4::text IS NULL OR action LIKE $4 || '%') AND ($5::text IS NULL OR actor=$5) AND ($6::text IS NULL OR target=$6) ORDER BY id DESC LIMIT $2 OFFSET $3`,
      [s, q.limit, q.offset, q.action ?? null, q.actor ?? null, q.target ?? null],
    );
  });
  app.get("/v1/admin/emails", async (req) => {
    const { s } = await authorize(req, "customers:read");
    const q = page
      .extend({ status: z.enum(["queued", "sent", "failed"]).optional(), search: z.string().max(254).optional() })
      .parse(req.query);
    return listEmails(pool, s, q);
  });
  app.get("/v1/admin/usage", async (req) => {
    const { s } = await authorize(req, "analytics:read");
    return many(
      pool,
      "SELECT to_char(day,'YYYY-MM-DD') AS day, requests FROM store_usage WHERE store_id=$1 AND day > current_date - 90 ORDER BY day",
      [s],
    );
  });
}
