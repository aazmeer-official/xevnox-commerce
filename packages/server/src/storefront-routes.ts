import { z } from "zod";
import * as cart from "./cart.js";
import * as catalog from "./catalog.js";
import { address, checkoutInput, createCheckout, getCheckout } from "./checkout.js";
import * as customers from "./customers.js";
import { one, sha256 } from "./db.js";
import { fail } from "./errors.js";
import { limitAttempts } from "./limits.js";
import * as orders from "./orders.js";
import type { ProviderEvent } from "./providers.js";
import * as recovery from "./recovery.js";
import { header, page, param, type RouteContext } from "./routes.js";
import { storeMethods } from "./shipping.js";

export function storefrontRoutes({ app, pool, payments, plugins, shipping, mock, auth, strict }: RouteContext) {
  type Req = Parameters<typeof header>[0];
  const customer = async (req: Req, storeId: string) => customers.sessionCustomer(pool, storeId, header(req, "x-customer-token"));
  const cartAccess = async (req: Req, storeId: string): Promise<cart.CartAccess> => ({
    token: header(req, "x-cart-token"),
    customerId: header(req, "x-customer-token") ? (await customer(req, storeId)).id : null,
  });

  app.get("/v1/products", async (req) => catalog.listProducts(pool, await auth(req), catalog.listQuery.parse(req.query)));
  app.get("/v1/products/:id", async (req) => catalog.getProduct(pool, await auth(req), param(req, "id")));
  app.get("/v1/categories", async (req) => catalog.categories(pool, await auth(req)));
  app.get("/v1/store", async (req) => {
    const s = await auth(req);
    return {
      ...(await one(pool, `SELECT name, currency, tax_inclusive AS "taxInclusive" FROM stores WHERE id=$1`, [s])),
      paymentProviders: payments.available(),
    };
  });
  const country = z.string().regex(/^[A-Z]{2}$/);
  app.get("/v1/shipping", async (req) => storeMethods(pool, await auth(req), z.object({ country }).parse(req.query).country, 0));

  // ---- Customer accounts ----
  const password = z.string().min(10).max(200);
  const credentials = z.object({ email: z.email(), password }).strict();
  app.post("/v1/auth/register", strict, async (req) => {
    const storeId = await auth(req);
    const b = credentials.extend({ name: z.string().min(1).max(200) }).parse(req.body);
    return customers.register(pool, storeId, b.email, b.password, b.name);
  });
  app.post("/v1/auth/login", strict, async (req) => {
    const storeId = await auth(req);
    const b = credentials.extend({ password: z.string().min(1).max(200) }).parse(req.body);
    const attempts = await limitAttempts(pool, "login", [storeId, b.email.toLowerCase(), req.ip], 10, 900);
    const result = await customers.login(pool, storeId, b.email, b.password);
    await attempts.clear();
    return result;
  });
  app.post("/v1/auth/logout", async (req) => {
    const storeId = await auth(req);
    await pool.query("DELETE FROM sessions WHERE store_id=$1 AND token_hash=$2", [storeId, sha256(header(req, "x-customer-token"))]);
    return { ok: true };
  });
  app.post("/v1/auth/password-reset", strict, async (req) => {
    const s = await auth(req);
    const { email } = z.object({ email: z.email() }).strict().parse(req.body);
    // Keyed by address only: nobody can flood one inbox by switching IPs.
    await limitAttempts(pool, "reset", [s, email.toLowerCase()], 5, 3600);
    await recovery.requestReset(pool, s, email);
    return { ok: true };
  });
  app.post("/v1/auth/password-reset/confirm", strict, async (req) => {
    const s = await auth(req);
    const b = z
      .object({ token: z.string().max(100), password })
      .strict()
      .parse(req.body);
    await recovery.confirmReset(pool, s, b.token, b.password);
    return { ok: true };
  });
  app.post("/v1/auth/verify-email", strict, async (req) => {
    const s = await auth(req);
    await recovery.verifyEmail(
      pool,
      s,
      z
        .object({ token: z.string().max(100) })
        .strict()
        .parse(req.body).token,
    );
    return { ok: true };
  });
  app.get("/v1/customers/me", async (req) => customer(req, await auth(req)));
  app.patch("/v1/customers/me", strict, async (req) => {
    const s = await auth(req);
    const me = await customer(req, s);
    const b = z
      .object({
        name: z.string().min(1).max(200).optional(),
        currentPassword: z.string().max(200).optional(),
        newPassword: password.optional(),
      })
      .strict()
      .parse(req.body);
    return customers.updateProfile(pool, s, me.id, header(req, "x-customer-token"), b);
  });
  app.post("/v1/customers/me/delete", strict, async (req) => {
    const s = await auth(req);
    const me = await customer(req, s);
    await customers.deleteAccount(
      pool,
      s,
      me.id,
      z
        .object({ password: z.string().max(200) })
        .strict()
        .parse(req.body).password,
    );
    return { ok: true };
  });
  const addressBody = z.object({ address, isDefault: z.boolean().optional() }).strict();
  app.get("/v1/customers/me/addresses", async (req) => {
    const s = await auth(req);
    return customers.listAddresses(pool, s, (await customer(req, s)).id);
  });
  app.post("/v1/customers/me/addresses", async (req) => {
    const s = await auth(req);
    return customers.saveAddress(pool, s, (await customer(req, s)).id, addressBody.parse(req.body));
  });
  app.put("/v1/customers/me/addresses/:id", async (req) => {
    const s = await auth(req);
    return customers.saveAddress(pool, s, (await customer(req, s)).id, { id: param(req, "id"), ...addressBody.parse(req.body) });
  });
  app.delete("/v1/customers/me/addresses/:id", async (req) => {
    const s = await auth(req);
    await customers.deleteAddress(pool, s, (await customer(req, s)).id, param(req, "id"));
    return { ok: true };
  });

  // ---- Cart ----
  app.post("/v1/carts", async (req) => {
    const s = await auth(req);
    return cart.createCart(pool, s, (await cartAccess(req, s)).customerId);
  });
  app.post("/v1/carts/merge", async (req) => {
    const s = await auth(req);
    const me = await customer(req, s);
    const { cartId } = z
      .object({ cartId: z.string().optional() })
      .strict()
      .parse(req.body ?? {});
    return { cart: await cart.mergeCart(pool, s, me.id, cartId ? { id: cartId, token: header(req, "x-cart-token") } : null) };
  });
  app.get("/v1/carts/:id", async (req) => {
    const s = await auth(req);
    await cart.requireCart(pool, s, param(req, "id"), await cartAccess(req, s));
    return cart.readCart(pool, s, param(req, "id"));
  });
  const quantity = z.number().int().min(1).max(999);
  app.post("/v1/carts/:id/items", async (req) => {
    const s = await auth(req);
    const body = z
      .object({ productId: z.string().optional(), variantId: z.string().optional(), quantity })
      .strict()
      .refine((b) => !!b.productId !== !!b.variantId, "Provide exactly one of productId or variantId")
      .parse(req.body);
    return cart.addItem(pool, s, param(req, "id"), await cartAccess(req, s), body);
  });
  app.patch("/v1/carts/:id/items/:itemId", async (req) => {
    const s = await auth(req);
    const b = z.object({ quantity }).strict().parse(req.body);
    return cart.setQuantity(pool, s, param(req, "id"), await cartAccess(req, s), param(req, "itemId"), b.quantity);
  });
  app.delete("/v1/carts/:id/items/:itemId", async (req) => {
    const s = await auth(req);
    return cart.removeItems(pool, s, param(req, "id"), await cartAccess(req, s), param(req, "itemId"));
  });
  app.delete("/v1/carts/:id/items", async (req) => {
    const s = await auth(req);
    return cart.removeItems(pool, s, param(req, "id"), await cartAccess(req, s));
  });
  const destination = {
    country,
    region: z.string().max(100).optional(),
    city: z.string().max(100).optional(),
    postalCode: z.string().max(20).optional(),
  };
  app.post("/v1/carts/:id/shipping", async (req) => {
    const s = await auth(req);
    const to = z.object(destination).strict().parse(req.body);
    await cart.requireCart(pool, s, param(req, "id"), await cartAccess(req, s));
    const lines = await cart.cartLines(pool, s, param(req, "id"));
    const { currency } = await one(pool, "SELECT currency FROM stores WHERE id=$1", [s]);
    return shipping.options(pool, s, cart.shippingRequest(lines, currency, to));
  });
  app.post("/v1/carts/:id/quote", async (req) => {
    const s = await auth(req);
    const b = z
      .object({
        ...destination,
        country: country.optional(),
        couponCode: z.string().min(1).max(64).optional(),
        shippingMethodId: z.string().optional(),
        email: z.email().optional(),
      })
      .strict()
      .parse(req.body);
    // Coupon codes are guessable, so failed guesses are limited per visitor.
    const guess = b.couponCode ? await limitAttempts(pool, "coupon", [s, req.ip], 30, 600) : null;
    const quote = await cart.quoteCart(pool, shipping, s, param(req, "id"), await cartAccess(req, s), b);
    await guess?.clear();
    return quote;
  });

  // ---- Checkout and payment ----
  const checkoutToken = (req: Req) => header(req, "x-checkout-token");
  app.post("/v1/checkouts", async (req) => {
    const s = await auth(req);
    const input = checkoutInput.parse(req.body);
    return createCheckout(pool, { shipping, plugins }, s, await cartAccess(req, s), input);
  });
  app.get("/v1/checkouts/:id", async (req) => getCheckout(pool, await auth(req), param(req, "id"), checkoutToken(req)));
  app.post("/v1/checkouts/:id/cancel", async (req) => {
    const s = await auth(req);
    const id = param(req, "id");
    await getCheckout(pool, s, id, checkoutToken(req));
    await payments.close(id, "cancelled");
    return getCheckout(pool, s, id, checkoutToken(req));
  });
  app.post("/v1/checkouts/:id/payment", async (req) => {
    const s = await auth(req);
    const { provider } = z.object({ provider: z.string() }).strict().parse(req.body);
    return payments.start(s, param(req, "id"), checkoutToken(req), provider);
  });
  // Asks the provider for the truth; the request body carries no payment claim at all.
  app.post("/v1/checkouts/:id/sync", async (req) => {
    const s = await auth(req);
    const id = param(req, "id");
    await getCheckout(pool, s, id, checkoutToken(req));
    const p = await one(
      pool,
      "SELECT provider, provider_ref FROM payments WHERE checkout_id=$1 AND provider_ref IS NOT NULL ORDER BY created_at DESC LIMIT 1",
      [id],
    );
    if (p) await payments.reconcile(p.provider, p.provider_ref);
    return getCheckout(pool, s, id, checkoutToken(req));
  });
  if (mock) {
    app.post("/v1/checkouts/:id/mock-pay", async (req) => {
      const s = await auth(req);
      const id = param(req, "id");
      await getCheckout(pool, s, id, checkoutToken(req));
      const { outcome } = z.object({ outcome: z.enum(["succeeded", "failed"]).default("succeeded") }).parse(req.body ?? {});
      const p = await one(pool, "SELECT provider_ref FROM payments WHERE checkout_id=$1 AND provider='mock' AND status='pending'", [id]);
      if (!p) fail("PAYMENT_FAILED", "Start a mock payment first");
      await mock.complete(p.provider_ref, outcome);
      return { ok: true };
    });
  }
  app.post("/webhooks/:provider", { config: { rateLimit: false } }, async (req) => {
    const provider = payments.provider(param(req, "provider"));
    if (!provider.parseWebhook) fail("NOT_FOUND", "Provider has no webhooks");
    let event: ProviderEvent | null;
    try {
      event = provider.parseWebhook((req as unknown as { rawBody: Buffer }).rawBody, req.headers);
    } catch {
      fail("UNAUTHORIZED", "Invalid webhook signature");
    }
    if (event) await payments.handleEvent(provider.name, event);
    return { received: true };
  });

  app.get("/v1/orders/mine", async (req) => {
    const s = await auth(req);
    const me = await customer(req, s);
    return orders.listOrders(pool, s, { customerId: me.id, ...page.parse(req.query) });
  });
  app.get("/v1/orders/mine/:id", async (req) => {
    const s = await auth(req);
    return orders.getOrder(pool, s, param(req, "id"), (await customer(req, s)).id);
  });
}
