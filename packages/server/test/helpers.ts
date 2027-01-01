import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { type CheckoutInput, type Commerce, type CommerceError, createCommerce, memoryStorage } from "@xevnox/commerce";
import { createAdmin } from "@xevnox/commerce/admin";
import { type AppOptions, buildApp, createPool, createStore, migrate, type Permission, type StoreOptions } from "@xevnox/commerce-server";
import { Ajv } from "ajv";
import type { FastifyReply, FastifyRequest } from "fastify";

export const pool = createPool(process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test");
export const address = { name: "Test", line1: "1 Street", city: "Lahore", postalCode: "54000", country: "PK" };
export const code = async (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: CommerceError) => e.code ?? e.message,
  );

/** The routes in the source, with the permission they ask for. A new route is tested without anybody having to remember it. */
function routesIn(files: string[], prefix: string) {
  return files.flatMap((file) => {
    const source = readFileSync(new URL(`../src/${file}.ts`, import.meta.url), "utf8");
    const parts = source.split(/(?=\bapp\.(?:get|post|put|patch|delete)\()/).slice(1);
    return parts.flatMap((part) => {
      const [, method, path] = part.match(/^app\.(get|post|put|patch|delete)\(\s*"(\/v1\/[^"]*)"/) ?? [];
      if (!method || !path?.startsWith(prefix)) return [];
      return [
        {
          method: method.toUpperCase(),
          path,
          url: path.replace(/:\w+/g, "x"),
          permission: part.match(/authorize\(req, "([^"]+)"\)/)?.[1] as Permission | undefined,
        },
      ];
    });
  });
}

export const adminRoutes = () => routesIn(["admin-routes", "admin-orders-routes", "admin-settings-routes"], "/v1/admin");
export const storefrontRoutes = () => routesIn(["storefront-routes"], "/v1/");

const description = JSON.parse(readFileSync(new URL("../openapi.json", import.meta.url), "utf8"));
/** Every field that the server sends has to be in openapi.json, and every promised field has to be sent. */
const strictly = (s: any): any =>
  Array.isArray(s)
    ? s.map(strictly)
    : s && typeof s === "object"
      ? {
          ...(s.type === "object" && s.properties && !s.additionalProperties && { additionalProperties: false }),
          ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, strictly(v)])),
        }
      : s;
const ajv = new Ajv({ strict: false, allErrors: true });
ajv.addSchema({ $id: "api", components: strictly(description.components) });
const mismatches = new Set<string>();
const checks = new Map<string, ReturnType<typeof ajv.compile> | undefined>();
/** The answers of all tests are compared with the description of the API that other programs are written from. */
function compareWithDescription(app: Awaited<ReturnType<typeof buildApp>>["app"]) {
  app.addHook("onSend", async (req: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    const route = req.routeOptions.url;
    if (!route || reply.statusCode !== 200 || typeof payload !== "string" || !String(reply.getHeader("content-type")).includes("json"))
      return;
    const key = `${req.method} ${route}`;
    if (!checks.has(key)) {
      const schema =
        description.paths[route.replace(/:(\w+)/g, "{$1}")]?.[req.method.toLowerCase()]?.responses[200].content?.["application/json"]
          ?.schema;
      checks.set(key, schema && ajv.compile(JSON.parse(JSON.stringify(strictly(schema)).replaceAll('"#/', '"api#/'))));
    }
    const check = checks.get(key);
    if (check && !check(JSON.parse(payload)))
      mismatches.add(`${key}: ${check.errors!.map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`).join("; ")}`);
  });
}

export async function setup(options: Omit<AppOptions, "pool"> = {}, store: StoreOptions = {}) {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await migrate(pool);
  const server = await buildApp({
    pool,
    enableMock: true,
    rateLimitMax: 10_000,
    strictRateLimitMax: 10_000,
    allowPrivateWebhooks: true,
    ...options,
  });
  compareWithDescription(server.app);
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
    async buy(c: Commerce, id: string, quantity = 1, extra: Partial<CheckoutInput> = {}) {
      await c.cart.add(id, quantity);
      const checkout = await c.checkout.create({ email: "buyer@example.com", shippingAddress: address, shippingMethodId, ...extra });
      await c.payments.create({ checkoutId: checkout.id, provider: "mock" });
      await c.payments.mockComplete(checkout.id).catch(() => undefined); // zero-total checkouts have no mock payment
      const done = await c.payments.verify(checkout.id);
      const order = await admin.orders.get(done.order!.id);
      return { ...order, paymentId: order.paymentId! };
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
      if (mismatches.size) throw new Error(`The server answers something else than openapi.json says:\n${[...mismatches].join("\n")}`);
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
