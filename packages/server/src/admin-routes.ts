import { readFile } from "node:fs/promises";
import { z } from "zod";
import { adminOrderRoutes } from "./admin-orders-routes.js";
import { adminSettingsRoutes } from "./admin-settings-routes.js";
import * as catalog from "./catalog.js";
import { audit, KEY_WORKS, many, newId, one, sha256, tx } from "./db.js";
import { fail, isCode } from "./errors.js";
import * as events from "./events.js";
import * as inventory from "./inventory.js";
import { clientKey, limitAttempts } from "./limits.js";
import * as mfa from "./mfa.js";
import { countUpload } from "./platform.js";
import * as recovery from "./recovery.js";
import * as reviews from "./reviews.js";
import { header, page, param, type RouteContext } from "./routes.js";
import * as staff from "./staff.js";
import { removeFile, storeFile, storeImage } from "./storage.js";

export interface Actor {
  /** Store id. */ s: string /** Email of the staff member or id of the API key, for the audit log. */;
  actor: string;
  permissions: readonly staff.Permission[];
  person: boolean;
  /** False when a signed-in person has not typed the password for a while. Keys have no password, so for them it is always true. */
  confirmed: boolean;
}
type Req = Parameters<typeof header>[0];
export type Authorize = (req: Req, permission: staff.Permission) => Promise<Actor>;
/** Changes that could be sent twice by accident carry a key, and the second copy has no effect. */
export const idempotencyKey = (req: Req): string => {
  const key = header(req, "idempotency-key");
  if (!key || key.length > 200) fail("VALIDATION_ERROR", "Idempotency-Key header is required");
  if (/^(cancel|surplus|oversold|external|return|chargeback)_/.test(key))
    fail("VALIDATION_ERROR", "Idempotency-Key uses a reserved prefix");
  return key;
};

export async function adminRoutes(context: RouteContext) {
  const { app, pool, plugins, strict } = context;
  /** Every admin route calls this first. It accepts a staff session or a secret API key, then checks the permission. */
  const authorize: Authorize = async (req, permission) => {
    const token = header(req, "x-admin-token");
    let who: Actor;
    if (token) {
      const session = await staff.staffSession(pool, token);
      // Until it is set up, the session is good for nothing but setting it up.
      if (context.staffMfaRequired && !session.mfa && staff.needsMfa(session.permissions))
        fail("MFA_SETUP_REQUIRED", "Set up two-step sign-in first. Your role needs it.");
      who = {
        s: session.storeId,
        actor: session.email,
        permissions: session.permissions,
        person: true,
        confirmed: session.confirmed,
      };
    } else {
      const key = await one(pool, `SELECT id, store_id, kind, permissions FROM api_keys WHERE key_hash=$1 AND ${KEY_WORKS}`, [
        sha256(header(req, "x-api-key")),
      ]);
      if (!key) fail("UNAUTHORIZED", "Sign in or provide a secret API key");
      if (key.kind !== "secret") fail("FORBIDDEN", "A secret key is required");
      context.keyUsed(key.id);
      const all = staff.PERMISSIONS.secret_key;
      const permissions = key.permissions ? all.filter((p) => key.permissions.includes(p)) : all;
      who = { s: key.store_id, actor: key.id, permissions, person: false, confirmed: true };
    }
    if (!who.permissions.includes(permission)) fail("FORBIDDEN", `This action needs the ${permission} permission`);
    if (req.method !== "GET" && mfa.SENSITIVE.includes(permission)) staff.assertConfirmed(who);
    return who;
  };

  // ---- Dashboard files and staff session ----
  for (const [path, file, type] of [
    ["/admin", "index.html", "text/html"],
    ["/admin/app.js", "app.js", "text/javascript"],
    ["/admin/ui.js", "ui.js", "text/javascript"],
    ["/admin/sales.js", "sales.js", "text/javascript"],
    ["/admin/money.js", "money.js", "text/javascript"],
    ["/admin/catalog.js", "catalog.js", "text/javascript"],
    ["/admin/system.js", "system.js", "text/javascript"],
    ["/admin/style.css", "style.css", "text/css"],
  ] as const) {
    const body = await readFile(new URL(`../admin/${file}`, import.meta.url), "utf8");
    app.get(path, async (_req, reply) => reply.type(`${type}; charset=utf-8`).send(body));
  }
  /** Six digits can be guessed, so there are few tries, whatever address they come from. */
  const beforeCode = (adminId: string) => limitAttempts(pool, "staff-code", [adminId], 5, 900);
  app.post("/v1/admin/login", strict, async (req) => {
    const b = z
      .object({ email: z.email(), password: z.string().min(1).max(200), code: z.string().max(40).optional() })
      .strict()
      .parse(req.body);
    const attempts = await limitAttempts(pool, "staff-login", [b.email.toLowerCase(), clientKey(req.ip)], 10, 900);
    const result = await staff.adminLogin(pool, b.email, b.password, b.code, beforeCode).catch(async (e) => {
      // The password was right. It is the code that is missing or wrong, and those have a limit of their own.
      if (isCode(e, "MFA_REQUIRED")) await attempts.clear();
      throw e;
    });
    await attempts.clear();
    return result;
  });
  app.post("/v1/admin/password-reset", strict, async (req) => {
    const { email } = z.object({ email: z.email() }).strict().parse(req.body);
    await limitAttempts(pool, "staff-reset", [email.toLowerCase()], 5, 3600);
    await recovery.requestStaffReset(pool, email, context.publicUrl);
    return { ok: true };
  });
  app.post("/v1/admin/password-reset/confirm", strict, async (req) => {
    const b = z
      .object({ token: z.string().max(200), password: z.string().max(200) })
      .strict()
      .parse(req.body);
    await recovery.confirmStaffReset(pool, b.token, b.password);
    return { ok: true };
  });
  app.post("/v1/admin/logout", async (req) => {
    await pool.query("DELETE FROM admin_sessions WHERE token_hash=$1", [sha256(header(req, "x-admin-token"))]);
    return { ok: true };
  });
  app.get("/v1/admin/me", async (req) => {
    const me = await staff.staffSession(pool, header(req, "x-admin-token"));
    const store = await one(pool, "SELECT name, currency, timezone, status FROM stores WHERE id=$1", [me.storeId]);
    return {
      email: me.email,
      role: me.role,
      permissions: me.permissions,
      store,
      paymentProviders: context.payments.names(),
      mfa: await staff.mfaState(pool, me, context.staffMfaRequired),
    };
  });
  /** For a session's own affairs, which must also work while two-step sign-in still has to be set up. */
  const own = async (req: Req, confirmed = false) => {
    const token = header(req, "x-admin-token");
    const me = await staff.staffSession(pool, token);
    if (confirmed) staff.assertConfirmed(me);
    return { me, token };
  };
  app.post("/v1/admin/me/confirm", strict, async (req) => {
    const { me, token } = await own(req);
    const b = z
      .object({ password: z.string().max(200), code: z.string().max(40).optional() })
      .strict()
      .parse(req.body);
    const attempts = await limitAttempts(pool, "staff-password", [me.id], 10, 900);
    await staff.confirmStaff(pool, me, token, b.password, b.code, beforeCode);
    await attempts.clear();
    return { ok: true };
  });
  app.post("/v1/admin/me/mfa/setup", strict, async (req) => {
    const { me } = await own(req, true);
    const store = (await one(pool, "SELECT name FROM stores WHERE id=$1", [me.storeId]))!;
    return mfa.startSetup(pool, me, store.name);
  });
  app.post("/v1/admin/me/mfa/enable", strict, async (req) => {
    const { me, token } = await own(req, true);
    const { code } = z
      .object({ code: z.string().max(40) })
      .strict()
      .parse(req.body);
    await limitAttempts(pool, "staff-setup", [me.id], 10, 900);
    return mfa.finishSetup(pool, me, token, code);
  });
  app.post("/v1/admin/me/mfa/recovery-codes", strict, async (req) => mfa.renewRecoveryCodes(pool, (await own(req, true)).me));
  app.post("/v1/admin/me/mfa/disable", strict, async (req) => {
    await staff.disableMfa(pool, (await own(req, true)).me, context.staffMfaRequired);
    return { ok: true };
  });
  app.post("/v1/admin/me/password", strict, async (req) => {
    const { me, token } = await own(req);
    if (me.mfa) staff.assertConfirmed(me);
    const b = z
      .object({ currentPassword: z.string().max(200), newPassword: z.string().max(200) })
      .strict()
      .parse(req.body);
    const attempts = await limitAttempts(pool, "staff-password", [me.id], 10, 900);
    await staff.changeStaffPassword(pool, me, token, b.currentPassword, b.newPassword);
    await attempts.clear();
    return { ok: true };
  });

  // ---- Catalogue ----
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
  app.delete("/v1/admin/products/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    await catalog.deleteProduct(pool, s, param(req, "id"), actor);
    return { ok: true };
  });
  app.post("/v1/admin/products/:id/variants", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.addVariant(pool, s, param(req, "id"), catalog.variantInput.parse(req.body), actor);
  });
  app.patch("/v1/admin/variants/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.updateVariant(pool, s, param(req, "id"), catalog.variantPatch.parse(req.body), actor);
  });
  /** For bodies of many megabytes: who is asking is checked before the body is read, so strangers cannot fill the memory. */
  const upload = (megabytes: number) => ({
    bodyLimit: megabytes * 1024 * 1024,
    onRequest: async (req: Req) => void (await authorize(req, "catalog:write")),
  });
  app.post("/v1/admin/variants/:id/files", upload(50), async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    const { filename } = z.object({ filename: z.string().min(1).max(200) }).parse(req.query);
    return storeFile(pool, plugins.storage, s, param(req, "id"), filename, req.body, actor);
  });
  app.delete("/v1/admin/files/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    await removeFile(pool, plugins.storage, s, param(req, "id"), actor);
    return { ok: true };
  });
  app.post("/v1/admin/media", upload(5), async (req) => {
    const { s } = await authorize(req, "catalog:write");
    return storeImage(plugins.storage, req.body, (bytes) => countUpload(pool, s, bytes));
  });
  app.get("/v1/admin/categories", async (req) => catalog.categories(pool, (await authorize(req, "catalog:read")).s, true));
  app.post("/v1/admin/categories", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.createCategory(pool, s, catalog.categoryInput.parse(req.body), actor);
  });
  app.patch("/v1/admin/categories/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    await catalog.updateCategory(pool, s, param(req, "id"), catalog.categoryPatch.parse(req.body), actor);
    return { ok: true };
  });
  app.delete("/v1/admin/categories/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    await catalog.deleteCategory(pool, s, param(req, "id"), actor);
    return { ok: true };
  });
  app.get("/v1/admin/collections", async (req) => catalog.listCollections(pool, (await authorize(req, "catalog:read")).s, true));
  app.post("/v1/admin/collections", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return catalog.createCollection(pool, s, catalog.collectionInput.parse(req.body), actor);
  });
  app.patch("/v1/admin/collections/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    await catalog.updateCollection(
      pool,
      s,
      param(req, "id"),
      catalog.collectionPatch.parse(req.body),
      Object.keys(req.body as object),
      actor,
    );
    return { ok: true };
  });
  app.put("/v1/admin/collections/:id/products", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    await catalog.setCollectionProducts(
      pool,
      s,
      param(req, "id"),
      z
        .object({ productIds: z.array(z.string()).max(1000) })
        .strict()
        .parse(req.body).productIds,
      actor,
    );
    return { ok: true };
  });
  app.delete("/v1/admin/collections/:id", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    await catalog.deleteCollection(pool, s, param(req, "id"), actor);
    return { ok: true };
  });

  // ---- Stock ----
  app.post("/v1/admin/inventory/:variantId", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    const b = z
      .object({
        delta: z.number().int().min(-1_000_000).max(1_000_000),
        reason: z.string().min(1).max(200),
        locationId: z.string().optional(),
      })
      .strict()
      .parse(req.body);
    return inventory.adjustStock(pool, s, param(req, "variantId"), b, actor);
  });
  app.get("/v1/admin/inventory/:variantId", async (req) => {
    const { s } = await authorize(req, "catalog:read");
    const q = page.parse(req.query);
    return inventory.movements(pool, s, param(req, "variantId"), q.limit, q.offset);
  });
  app.get("/v1/admin/inventory/:variantId/levels", async (req) =>
    inventory.levels(pool, (await authorize(req, "catalog:read")).s, param(req, "variantId")),
  );
  app.post("/v1/admin/inventory-transfers", async (req) => {
    const { s, actor } = await authorize(req, "catalog:write");
    return inventory.transferStock(
      pool,
      s,
      z
        .object({ variantId: z.string(), from: z.string(), to: z.string(), quantity: z.number().int().min(1).max(1_000_000) })
        .strict()
        .parse(req.body),
      actor,
    );
  });
  const locationFields = {
    name: z.string().trim().min(1).max(100),
    address: z.record(z.string().max(40), z.string().max(200)),
    priority: z.number().int().min(0).max(1000),
    active: z.boolean(),
  };
  app.get("/v1/admin/locations", async (req) => {
    const { s } = await authorize(req, "catalog:read");
    return many(
      pool,
      `SELECT l.id, l.name, l.address, l.priority, l.active, COALESCE(sum(x.on_hand),0)::int AS units FROM locations l LEFT JOIN stock_levels x ON x.location_id=l.id WHERE l.store_id=$1 GROUP BY l.id ORDER BY l.priority, l.name`,
      [s],
    );
  });
  app.post("/v1/admin/locations", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z
      .object({
        ...locationFields,
        address: locationFields.address.default({}),
        priority: locationFields.priority.default(0),
        active: z.boolean().default(true),
      })
      .strict()
      .parse(req.body);
    const id = newId("loc");
    await pool.query("INSERT INTO locations (id,store_id,name,address,priority,active) VALUES ($1,$2,$3,$4,$5,$6)", [
      id,
      s,
      b.name,
      b.address,
      b.priority,
      b.active,
    ]);
    await audit(pool, s, actor, "location.created", id, { name: b.name });
    return { id };
  });
  app.patch("/v1/admin/locations/:id", async (req) => {
    const { s, actor } = await authorize(req, "settings:write");
    const b = z.object(locationFields).partial().strict().parse(req.body);
    await tx(pool, async (c) => {
      // All locations of the store are locked, so two people cannot switch off the last two at the same time.
      const all = await many(c, "SELECT id, active FROM locations WHERE store_id=$1 ORDER BY id FOR UPDATE", [s]);
      if (!all.some((l) => l.id === param(req, "id"))) fail("NOT_FOUND", "Location not found");
      if (b.active === false && !all.some((l) => l.active && l.id !== param(req, "id")))
        fail("CONFLICT", "A store needs at least one active location");
      await c.query(
        "UPDATE locations SET name=COALESCE($3,name), address=COALESCE($4,address), priority=COALESCE($5,priority), active=COALESCE($6,active) WHERE store_id=$1 AND id=$2",
        [s, param(req, "id"), b.name ?? null, b.address ?? null, b.priority ?? null, b.active ?? null],
      );
      await audit(c, s, actor, "location.updated", param(req, "id"), b);
    });
    return { ok: true };
  });

  // ---- Discounts ----
  const PROMOTION = `id, code, title, automatic, type, value, min_subtotal AS "minSubtotal", max_discount AS "maxDiscount", usage_limit AS "usageLimit", per_customer_limit AS "perCustomerLimit",
    starts_at AS "startsAt", expires_at AS "expiresAt", category, tag, product_ids AS "productIds", combinable, active`;
  app.get("/v1/admin/coupons", async (req) => {
    const { s } = await authorize(req, "catalog:read");
    return many(
      pool,
      `SELECT ${PROMOTION}, (SELECT count(*)::int FROM checkout_discounts d JOIN checkouts k ON k.id=d.checkout_id WHERE d.coupon_id=c.id AND k.status='completed') AS used FROM coupons c WHERE store_id=$1 ORDER BY created_at DESC, id LIMIT 200`,
      [s],
    );
  });
  const limit = z.number().int().min(1).nullable();
  const date = z.iso.datetime({ offset: true }).nullable();
  const amount = z.number().int().min(0).max(1_000_000_000);
  const promotionFields = {
    title: z.string().max(100),
    value: amount,
    minSubtotal: amount,
    maxDiscount: amount.nullable(),
    usageLimit: limit,
    perCustomerLimit: limit,
    startsAt: date,
    expiresAt: date,
    category: z.string().max(100).nullable(),
    tag: z.string().max(50).nullable(),
    productIds: z.array(z.string()).min(1).max(500).nullable(),
    combinable: z.boolean(),
    active: z.boolean(),
  };
  const couponInput = z
    .object({
      ...promotionFields,
      code: z.string().trim().min(1).max(64).optional(),
      automatic: z.boolean().default(false),
      type: z.enum(["percent", "fixed", "free_shipping"]),
      title: promotionFields.title.default(""),
      value: amount.default(0),
      minSubtotal: amount.default(0),
      maxDiscount: amount.nullable().default(null),
      usageLimit: limit.default(null),
      perCustomerLimit: limit.default(null),
      startsAt: date.default(null),
      expiresAt: date.default(null),
      category: promotionFields.category.default(null),
      tag: promotionFields.tag.default(null),
      productIds: promotionFields.productIds.default(null),
      combinable: z.boolean().default(false),
      active: z.boolean().default(true),
    })
    .strict()
    .refine((v) => v.type !== "percent" || v.value <= 100, "Percent cannot exceed 100")
    .refine((v) => v.automatic !== !!v.code, "Give a code, or set automatic without a code")
    .refine((v) => !v.automatic || !!v.title, "Automatic promotions need a title")
    .refine((v) => !v.automatic || (v.usageLimit === null && v.perCustomerLimit === null), "Automatic promotions cannot have usage limits");
  const COUPON_COLUMN: Record<keyof typeof promotionFields, string> = {
    title: "title",
    value: "value",
    minSubtotal: "min_subtotal",
    maxDiscount: "max_discount",
    usageLimit: "usage_limit",
    perCustomerLimit: "per_customer_limit",
    startsAt: "starts_at",
    expiresAt: "expires_at",
    category: "category",
    tag: "tag",
    productIds: "product_ids",
    combinable: "combinable",
    active: "active",
  };
  app.post("/v1/admin/coupons", async (req) => {
    const { s, actor } = await authorize(req, "discounts:write");
    const b = couponInput.parse(req.body);
    const id = newId("cpn");
    const code = b.code?.toUpperCase() ?? null;
    const fields = Object.keys(COUPON_COLUMN) as (keyof typeof promotionFields)[];
    await tx(pool, async (c) => {
      await c.query(
        `INSERT INTO coupons (id,store_id,code,automatic,type,${fields.map((f) => COUPON_COLUMN[f]).join(",")}) VALUES ($1,$2,$3,$4,$5,${fields.map((_, i) => `$${i + 6}`).join(",")})`,
        [id, s, code, b.automatic, b.type, ...fields.map((f) => b[f])],
      );
      await audit(c, s, actor, "coupon.created", id, { code, type: b.type, value: b.value });
      await events.emit(c, s, "coupon.created", { coupon: { id, ...b, code } });
    });
    return { id };
  });
  app.patch("/v1/admin/coupons/:id", async (req) => {
    const { s, actor } = await authorize(req, "discounts:write");
    const b = z.object(promotionFields).partial().strict().parse(req.body);
    const fields = Object.keys(b) as (keyof typeof b)[];
    await tx(pool, async (c) => {
      const before = await one(c, "SELECT type, automatic FROM coupons WHERE store_id=$1 AND id=$2 FOR UPDATE", [s, param(req, "id")]);
      if (!before) fail("NOT_FOUND", "Coupon not found");
      if (before.type === "percent" && (b.value ?? 0) > 100) fail("VALIDATION_ERROR", "Percent cannot exceed 100");
      if (before.automatic && (b.usageLimit || b.perCustomerLimit))
        fail("VALIDATION_ERROR", "Automatic promotions cannot have usage limits");
      if (before.automatic && b.title === "") fail("VALIDATION_ERROR", "Automatic promotions need a title");
      if (fields.length)
        await c.query(`UPDATE coupons SET ${fields.map((f, i) => `${COUPON_COLUMN[f]}=$${i + 3}`).join(",")} WHERE store_id=$1 AND id=$2`, [
          s,
          param(req, "id"),
          ...fields.map((f) => b[f]),
        ]);
      await audit(c, s, actor, "coupon.updated", param(req, "id"), b);
    });
    return { ok: true };
  });
  app.delete("/v1/admin/coupons/:id", async (req) => {
    const { s, actor } = await authorize(req, "discounts:write");
    await tx(pool, async (c) => {
      if (await one(c, "SELECT 1 FROM checkout_discounts WHERE store_id=$1 AND coupon_id=$2 LIMIT 1", [s, param(req, "id")]))
        fail("CONFLICT", "This promotion was already used. Turn it off instead, so that past orders stay complete.");
      const res = await c.query("DELETE FROM coupons WHERE store_id=$1 AND id=$2", [s, param(req, "id")]);
      if (!res.rowCount) fail("NOT_FOUND", "Coupon not found");
      await audit(c, s, actor, "coupon.deleted", param(req, "id"));
    });
    return { ok: true };
  });

  // ---- Reviews ----
  app.get("/v1/admin/reviews", async (req) => {
    const { s } = await authorize(req, "reviews:write");
    return reviews.listReviews(pool, s, page.extend({ status: z.enum(["pending", "approved", "rejected"]).optional() }).parse(req.query));
  });
  app.patch("/v1/admin/reviews/:id", async (req) => {
    const { s, actor } = await authorize(req, "reviews:write");
    return reviews.moderateReview(pool, s, param(req, "id"), reviews.reviewPatch.parse(req.body), actor);
  });

  adminOrderRoutes(context, authorize);
  adminSettingsRoutes(context, authorize);
}
