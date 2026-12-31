import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { type Commerce, type CommerceError, createCommerce, memoryStorage } from "@xevnox/commerce";
import { createAdmin } from "@xevnox/commerce/admin";
import { type AppOptions, buildApp, createPool, createStore, migrate, type StoreOptions } from "@xevnox/commerce-server";

export const pool = createPool(process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test");
export const address = { name: "Test", line1: "1 Street", city: "Lahore", postalCode: "54000", country: "PK" };
export const code = async (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: CommerceError) => e.code ?? e.message,
  );

export async function setup(options: Omit<AppOptions, "pool"> = {}, store: StoreOptions = {}) {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await migrate(pool);
  const server = await buildApp({ pool, enableMock: true, rateLimitMax: 10_000, allowPrivateWebhooks: true, ...options });
  const url = await server.app.listen({ port: 0, host: "127.0.0.1" });
  const keys = await createStore(pool, "Test Store", store);
  const admin = createAdmin({ apiUrl: url, secretKey: keys.secretKey });
  const shippingMethodId = (await admin.shipping.create({ name: "Standard", country: "*", price: 200 })).id;
  let n = 0;
  const shop = (publicKey = keys.publicKey, storage = memoryStorage()): Commerce => createCommerce({ apiUrl: url, publicKey, storage });
  return {
    ...server,
    url,
    keys,
    admin,
    shippingMethodId,
    shop,
    async product(stock: number, price = 1000, extra: object = {}) {
      const s = `p${++n}`;
      return admin.products.create({
        title: s,
        slug: s,
        status: "active",
        variants: [{ sku: s, title: "Default", price, stock }],
        ...extra,
      });
    },
    /** Buys through the public SDK with the mock provider and returns the order. */
    async buy(c: Commerce, id: string, quantity = 1, extra: { couponCode?: string; email?: string } = {}) {
      await c.cart.add(id, quantity);
      const checkout = await c.checkout.create({ email: "buyer@example.com", shippingAddress: address, shippingMethodId, ...extra });
      await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
      await c.payments.mockComplete(checkout.id).catch(() => undefined); // zero-total checkouts have no mock payment
      const done = await c.payments.verify(checkout.id);
      return admin.orders.get(done.order!.id);
    },
    stock: async (productId: string) =>
      (await pool.query("SELECT on_hand, reserved FROM variants WHERE product_id=$1", [productId])).rows[0] as {
        on_hand: number;
        reserved: number;
      },
    /** Raw request, for headers and bodies the SDK would never send. */
    async raw(method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
      const res = await fetch(url + path, {
        method,
        headers: { ...(body !== undefined && { "content-type": "application/json" }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json().catch(() => null)) as any };
    },
    async teardown() {
      await server.app.close();
      await pool.end();
    },
  };
}
export type Env = Awaited<ReturnType<typeof setup>>;

/** A local HTTP receiver that records requests and answers with a status you control. */
export async function receiver() {
  const requests: { headers: IncomingMessage["headers"]; body: string }[] = [];
  const state = { status: 200, delayMs: 0 };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => {
      body += d;
    });
    req.on("end", () => {
      requests.push({ headers: req.headers, body });
      setTimeout(() => res.writeHead(state.status, { location: "http://127.0.0.1/other" }).end("ok"), state.delayMs);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`,
    requests,
    state,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
