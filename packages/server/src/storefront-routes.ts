import { z } from "zod";
import * as cart from "./cart.js";
import * as catalog from "./catalog.js";
import { address, checkoutInput, checkoutPatch, createCheckout, getCheckout, updateCheckout } from "./checkout.js";
import * as customers from "./customers.js";
import { one, sha256 } from "./db.js";
import { fail, reasonOf } from "./errors.js";
import * as giftCards from "./gift-cards.js";
import { invoiceHtml } from "./invoice.js";
import { clientKey, limitAttempts } from "./limits.js";
import * as orders from "./orders.js";
import type { PaymentProvider, ProviderEvent } from "./providers.js";
import * as recovery from "./recovery.js";
import * as returns from "./returns.js";
import * as reviews from "./reviews.js";
import { country, header, page, param, password, type RouteContext, sendFile, sendHtml } from "./routes.js";
import { storeMethods } from "./shipping.js";

export function storefrontRoutes({ app, pool, payments, plugins, shipping, mock, log, auth, strict }: RouteContext) {
  type Req = Parameters<typeof header>[0];
  const services = { shipping, tax: plugins.tax, plugins, log };
  const customer = async (req: Req, storeId: string) => customers.sessionCustomer(pool, storeId, header(req, "x-customer-token"));
  /** The store and the signed-in customer, or an error. */
  const signedIn = async (req: Req) => {
    const s = await auth(req);
    return { s, me: await customer(req, s) };
  };
  const cartAccess = async (req: Req, storeId: string): Promise<cart.CartAccess> => ({
    token: header(req, "x-cart-token"),
    customerId: header(req, "x-customer-token") ? (await customer(req, storeId)).id : null,
  });

  // ---- Catalogue ----
  app.get("/v1/products", async (req) => {
    const s = await auth(req);
    const q = catalog.listQuery.parse(req.query);
    // If the search service is down, the built-in search still finds something.
    const found =
      q.search && plugins.search
        ? await plugins.search.search({ storeId: s, query: q.search }).catch((e: Error) => void log(`search: ${e.message}`))
        : undefined;
    return catalog.listProducts(pool, s, q, false, found ?? undefined);
  });
  app.get("/v1/products/:id", async (req) => catalog.getProduct(pool, await auth(req), param(req, "id")));
  app.get("/v1/products/:id/related", async (req) => {
    const s = await auth(req);
    return catalog.relatedProducts(
      pool,
      s,
      param(req, "id"),
      z.object({ limit: z.coerce.number().int().min(1).max(20).default(4) }).parse(req.query).limit,
    );
  });
  app.get("/v1/products/:id/reviews", async (req) =>
    reviews.productReviews(pool, await auth(req), param(req, "id"), page.parse(req.query)),
  );
  app.put("/v1/products/:id/review", strict, async (req) => {
    const { s, me } = await signedIn(req);
    return reviews.saveReview(pool, s, me, param(req, "id"), reviews.reviewInput.parse(req.body));
  });
  app.delete("/v1/products/:id/review", async (req) => {
    const { s, me } = await signedIn(req);
    await reviews.removeOwnReview(pool, s, me.id, param(req, "id"));
    return { ok: true };
  });
  app.get("/v1/categories", async (req) => catalog.categories(pool, await auth(req)));
  app.get("/v1/collections", async (req) => catalog.listCollections(pool, await auth(req)));
  app.get("/v1/collections/:id", async (req) => catalog.getCollection(pool, await auth(req), param(req, "id")));
  app.get("/v1/store", async (req) => {
    const s = await auth(req);
    const offered = await payments.offered(s);
    return {
      ...(await one(
        pool,
        `SELECT name, currency, tax_inclusive AS "taxInclusive", return_window_days AS "returnWindowDays" FROM stores WHERE id=$1`,
        [s],
      )),
      paymentProviders: offered.map((p) => p.name),
      paymentMethods: offered.map((p) => ({ name: p.name, fields: p.fields ?? [] })),
    };
  });
  app.get("/v1/shipping", async (req) =>
    storeMethods(pool, await auth(req), z.object({ country, region: z.string().max(100).optional() }).parse(req.query), 0),
  );

  // ---- Customer accounts ----
  const credentials = z.object({ email: z.email(), password }).strict();
  app.post("/v1/auth/register", strict, async (req) => {
    const storeId = await auth(req);
    const b = credentials.extend({ name: z.string().trim().min(1).max(200) }).parse(req.body);
    return customers.register(pool, storeId, b.email, b.password, b.name);
  });
  app.post("/v1/auth/login", strict, async (req) => {
    const storeId = await auth(req);
    const b = credentials.extend({ password: z.string().min(1).max(200) }).parse(req.body);
    const attempts = await limitAttempts(pool, "login", [storeId, b.email.toLowerCase(), clientKey(req.ip)], 10, 900);
    const result = await customers.login(pool, storeId, b.email, b.password);
    await attempts.clear();
    return result;
  });
  app.post("/v1/auth/logout", async (req) => {
    const storeId = await auth(req);
    await pool.query("DELETE FROM sessions WHERE store_id=$1 AND token_hash=$2", [storeId, sha256(header(req, "x-customer-token"))]);
    return { ok: true };
  });
  app.post("/v1/auth/logout-everywhere", async (req) => {
    const { s, me } = await signedIn(req);
    await pool.query("DELETE FROM sessions WHERE store_id=$1 AND customer_id=$2", [s, me.id]);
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
  app.post("/v1/auth/verify-email/resend", strict, async (req) => {
    const { s, me } = await signedIn(req);
    await limitAttempts(pool, "verify", [s, me.id], 5, 3600);
    if (!me.emailVerified) await recovery.issueToken(pool, s, me.id, me.email, "verify");
    return { ok: true };
  });
  /** For actions that ask for the password again. A stolen session must not be a way to find out the password. */
  const confirmed = async <T>(storeId: string, customerId: string, run: () => Promise<T>): Promise<T> => {
    const attempts = await limitAttempts(pool, "password", [storeId, customerId], 10, 900);
    const result = await run();
    await attempts.clear();
    return result;
  };
  app.get("/v1/customers/me", async (req) => customer(req, await auth(req)));
  app.patch("/v1/customers/me", strict, async (req) => {
    const { s, me } = await signedIn(req);
    const b = z
      .object({
        name: z.string().trim().min(1).max(200).optional(),
        currentPassword: z.string().max(200).optional(),
        newPassword: password.optional(),
      })
      .strict()
      .parse(req.body);
    const update = () => customers.updateProfile(pool, s, me.id, header(req, "x-customer-token"), b);
    return b.newPassword ? confirmed(s, me.id, update) : update();
  });
  app.post("/v1/customers/me/delete", strict, async (req) => {
    const { s, me } = await signedIn(req);
    const b = z
      .object({ password: z.string().max(200) })
      .strict()
      .parse(req.body);
    await confirmed(s, me.id, () => customers.deleteAccount(pool, s, me.id, b.password));
    return { ok: true };
  });
  app.get("/v1/customers/me/export", strict, async (req) => {
    const { s, me } = await signedIn(req);
    return customers.exportData(pool, s, me.id);
  });
  app.get("/v1/customers/me/reviews", async (req) => {
    const { s, me } = await signedIn(req);
    return reviews.myReviews(pool, s, me.id);
  });
  const addressBody = z.object({ address, isDefault: z.boolean().optional() }).strict();
  app.get("/v1/customers/me/addresses", async (req) => {
    const { s, me } = await signedIn(req);
    return customers.listAddresses(pool, s, me.id);
  });
  app.post("/v1/customers/me/addresses", async (req) => {
    const { s, me } = await signedIn(req);
    return customers.saveAddress(pool, s, me.id, addressBody.parse(req.body));
  });
  app.put("/v1/customers/me/addresses/:id", async (req) => {
    const { s, me } = await signedIn(req);
    return customers.saveAddress(pool, s, me.id, { id: param(req, "id"), ...addressBody.parse(req.body) });
  });
  app.delete("/v1/customers/me/addresses/:id", async (req) => {
    const { s, me } = await signedIn(req);
    await customers.deleteAddress(pool, s, me.id, param(req, "id"));
    return { ok: true };
  });

  // ---- Gift cards ----
  const code = z.object({ code: z.string().min(4).max(64) }).strict();
  /** Every wrong code counts against the visitor, whichever form it was typed into. */
  const guessing = async <T>(req: Req, storeId: string, run: () => Promise<T>): Promise<T> => {
    const attempt = await limitAttempts(pool, "gift-card", [storeId, clientKey(req.ip)], 20, 600);
    const result = await run();
    await attempt.undo();
    return result;
  };
  app.post("/v1/gift-cards/balance", strict, async (req) => {
    const s = await auth(req);
    const b = code.parse(req.body);
    return guessing(req, s, () => giftCards.checkBalance(pool, s, b.code));
  });
  app.get("/v1/customers/me/gift-cards", async (req) => {
    const { s, me } = await signedIn(req);
    return giftCards.customerCards(pool, s, me.id);
  });
  app.post("/v1/customers/me/gift-cards", strict, async (req) => {
    const { s, me } = await signedIn(req);
    const b = code.parse(req.body);
    return guessing(req, s, () => giftCards.claimCard(pool, s, me.id, b.code));
  });
  app.get("/v1/customers/me/gift-cards/:id", async (req) => {
    const { s, me } = await signedIn(req);
    return giftCards.customerCard(pool, s, me.id, param(req, "id"));
  });

  // ---- Cart ----
  app.post("/v1/carts", async (req) => {
    const s = await auth(req);
    return cart.createCart(pool, s, (await cartAccess(req, s)).customerId);
  });
  app.post("/v1/carts/merge", async (req) => {
    const { s, me } = await signedIn(req);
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
      .object({ productId: z.string().optional(), variantId: z.string().optional(), quantity, metadata: cart.itemMetadata.optional() })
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
    if (lines.length && lines.every((l) => l.kind !== "physical")) return [];
    const { currency } = await one(pool, "SELECT currency FROM stores WHERE id=$1", [s]);
    return shipping.options(pool, s, cart.shippingRequest(lines, currency, to));
  });
  const cards = z.array(z.string().min(4).max(64)).max(giftCards.MAX_CARDS).optional();
  app.post("/v1/carts/:id/quote", async (req) => {
    const s = await auth(req);
    const b = z
      .object({
        ...destination,
        country: country.optional(),
        couponCode: z.string().min(1).max(64).optional(),
        shippingMethodId: z.string().optional(),
        email: z.email().optional(),
        giftCards: cards,
        giftCardIds: cards,
      })
      .strict()
      .parse(req.body);
    // Coupon codes are guessable, so failed guesses are limited per address. A whole campus or mobile network can share one address.
    const guess = b.couponCode ? await limitAttempts(pool, "coupon", [s, clientKey(req.ip)], 100, 600) : null;
    const run = async () => cart.quoteCart(pool, services, s, param(req, "id"), await cartAccess(req, s), b);
    const quote = b.giftCards?.length ? await guessing(req, s, run) : await run();
    await guess?.undo();
    return quote;
  });

  // ---- Checkout and payment ----
  const checkoutToken = (req: Req) => header(req, "x-checkout-token");
  app.post("/v1/checkouts", async (req) => {
    const s = await auth(req);
    const { replaceOpen, ...input } = checkoutInput.extend({ replaceOpen: z.boolean().default(false) }).parse(req.body);
    const access = await cartAccess(req, s);
    const key = header(req, "idempotency-key").slice(0, 200);
    const create = () =>
      createCheckout(pool, services, s, access, input, {
        repeat: key ? { key, secret: header(req, "x-cart-token") || header(req, "x-customer-token") } : undefined,
        // The owner of the cart may give up an unfinished checkout, for example one that was started on another device.
        replace: replaceOpen ? (id) => payments.close(id, "cancelled") : undefined,
      });
    return input.giftCards.length ? guessing(req, s, create) : create();
  });
  app.get("/v1/checkouts/:id", async (req) => getCheckout(pool, await auth(req), param(req, "id"), checkoutToken(req)));
  app.patch("/v1/checkouts/:id", async (req) => {
    const s = await auth(req);
    const patch = checkoutPatch.parse(req.body);
    const change = async () => updateCheckout(pool, services, s, param(req, "id"), checkoutToken(req), await cartAccess(req, s), patch);
    return patch.giftCards?.length ? guessing(req, s, change) : change();
  });
  app.post("/v1/checkouts/:id/cancel", async (req) => {
    const s = await auth(req);
    const id = param(req, "id");
    await getCheckout(pool, s, id, checkoutToken(req));
    await payments.close(id, "cancelled");
    return getCheckout(pool, s, id, checkoutToken(req));
  });
  app.post("/v1/checkouts/:id/payment", async (req) => {
    const s = await auth(req);
    const b = z
      .object({ provider: z.string().max(64), details: z.record(z.string().max(40), z.string().max(200)).default({}) })
      .strict()
      .parse(req.body);
    return payments.start(s, param(req, "id"), checkoutToken(req), b.provider, b.details);
  });
  // Asks the provider for the truth; the request body carries no payment claim at all.
  app.post("/v1/checkouts/:id/sync", async (req) => {
    const s = await auth(req);
    const id = param(req, "id");
    await getCheckout(pool, s, id, checkoutToken(req));
    const p = await one(
      pool,
      "SELECT provider, provider_ref FROM payments WHERE checkout_id=$1 AND provider<>'gift_card' AND provider_ref IS NOT NULL ORDER BY created_at DESC, id LIMIT 1",
      [id],
    );
    if (p) await payments.sync(p.provider, p.provider_ref);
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

  // ---- Messages from payment providers ----
  /** Checks the signature before anything is stored. Requests without a valid one leave no trace in the database. */
  const verified = (provider: PaymentProvider, req: Req, raw: Buffer): ProviderEvent | null => {
    if (!provider.parseWebhook) fail("NOT_FOUND", "Provider has no webhooks");
    try {
      return provider.parseWebhook(raw, req.headers);
    } catch (e) {
      log(`${provider.name} message refused: ${reasonOf(e)}`);
      fail("UNAUTHORIZED", "Invalid webhook signature");
    }
  };
  const rawBody = (req: Req) => (req as unknown as { rawBody?: Buffer }).rawBody ?? Buffer.alloc(0);
  app.post("/webhooks/:provider", { config: { rateLimit: false } }, async (req) => {
    const provider = payments.provider(param(req, "provider"));
    const event = verified(provider, req, rawBody(req));
    // Stored means safe: from here on the provider gets a success answer, also for repeats.
    if (event) await payments.receive(provider.name, event);
    return provider.webhookReply ?? { received: true };
  });
  /** The provider's page sends the customer back here. The message is checked like a webhook, and the shop then asks for the real state. */
  const back = async (req: Req, raw: Buffer): Promise<string> => {
    const provider = payments.provider(param(req, "provider"));
    const event = verified(provider, req, raw);
    if (!event) fail("VALIDATION_ERROR", "The payment page sent no usable answer");
    await payments.receive(provider.name, event);
    const target = await one(
      pool,
      "SELECT s.payment_return_url AS url, p.checkout_id FROM payments p JOIN stores s ON s.id=p.store_id WHERE p.provider=$1 AND p.provider_ref=$2",
      [provider.name, event.ref],
    );
    if (!target?.url) fail("NOT_FOUND", "This payment does not belong to a shop on this server");
    const url = new URL(target.url);
    url.searchParams.set("checkout", target.checkout_id);
    return url.href;
  };
  app.post("/payments/:provider/return", async (req, reply) => reply.redirect(await back(req, rawBody(req)), 303));
  app.get("/payments/:provider/return", async (req, reply) =>
    reply.redirect(await back(req, Buffer.from(req.url.split("?")[1] ?? "")), 303),
  );

  // ---- Orders ----
  const openFile = async (reply: Parameters<typeof sendFile>[0], file: Awaited<ReturnType<typeof orders.useDownload>>) =>
    sendFile(
      reply,
      file,
      (await plugins.storage?.readPrivate?.(file.storageKey)) ?? fail("NOT_FOUND", "The file is missing. Please contact the store."),
    );
  app.get("/v1/orders/mine", async (req) => {
    const { s, me } = await signedIn(req);
    return orders.listOrders(pool, s, { customerId: me.id, ...page.parse(req.query) });
  });
  app.get("/v1/orders/mine/:id", async (req) => {
    const { s, me } = await signedIn(req);
    const order = await orders.getOrder(pool, s, param(req, "id"), me.id);
    return {
      ...order,
      returns: await returns.listReturns(pool, s, { orderId: order.id, limit: 50, offset: 0 }),
      downloads: await orders.listDownloads(pool, s, order.id),
    };
  });
  app.get("/v1/orders/mine/:id/invoice", async (req, reply) => {
    const { s, me } = await signedIn(req);
    return sendHtml(reply, await invoiceHtml(pool, s, param(req, "id"), me.id));
  });
  app.get("/v1/orders/mine/:id/downloads/:fileId", async (req, reply) => {
    const { s, me } = await signedIn(req);
    const order = await orders.getOrder(pool, s, param(req, "id"), me.id);
    return openFile(reply, await orders.useDownload(pool, { storeId: s, orderId: order.id, fileId: param(req, "fileId") }));
  });
  /** What the system suggests to pay back is for staff. They decide, and the customer should not read it as a promise. */
  const forCustomer = ({ suggestedRefund: _forStaff, ...r }: Awaited<ReturnType<typeof returns.getReturn>>) => r;
  app.post("/v1/orders/mine/:id/returns", strict, async (req) => {
    const { s, me } = await signedIn(req);
    const order = await orders.getOrder(pool, s, param(req, "id"), me.id);
    return forCustomer(await returns.requestReturn(pool, s, order.id, returns.returnInput.parse(req.body), "customer"));
  });
  app.post("/v1/orders/mine/:id/returns/:returnId/cancel", async (req) => {
    const { s, me } = await signedIn(req);
    const order = await orders.getOrder(pool, s, param(req, "id"), me.id);
    return forCustomer(await returns.cancelReturn(pool, s, param(req, "returnId"), order.id, "customer"));
  });

  // The same for guests, with the link from their email instead of a session.
  const linked = async (req: Req) => {
    const s = await auth(req);
    return { s, orderId: await orders.orderByLink(pool, s, header(req, "x-order-token")) };
  };
  app.get("/v1/orders/track", async (req) => {
    const { s, orderId } = await linked(req);
    return {
      ...(await orders.trackOrder(pool, s, header(req, "x-order-token"))),
      returns: await returns.listReturns(pool, s, { orderId, limit: 50, offset: 0 }),
    };
  });
  app.get("/v1/orders/track/invoice", async (req, reply) => {
    const { s, orderId } = await linked(req);
    return sendHtml(reply, await invoiceHtml(pool, s, orderId));
  });
  app.get("/v1/orders/track/downloads/:fileId", async (req, reply) => {
    const { s, orderId } = await linked(req);
    return openFile(reply, await orders.useDownload(pool, { storeId: s, orderId, fileId: param(req, "fileId") }));
  });
  app.post("/v1/orders/track/returns", strict, async (req) => {
    const { s, orderId } = await linked(req);
    return forCustomer(await returns.requestReturn(pool, s, orderId, returns.returnInput.parse(req.body), "customer"));
  });
  /** The link in the order email. It needs no API key, because people open it from their inbox. */
  app.get("/v1/downloads/:token", strict, async (req, reply) =>
    openFile(reply, await orders.useDownload(pool, { token: param(req, "token") })),
  );
}
