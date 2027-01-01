import { type ChildProcess, spawn } from "node:child_process";
import { connect, createServer, type Server, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { createCommerce, memoryStorage } from "@xevnox/commerce";
import { createAdmin } from "@xevnox/commerce/admin";
import { checkIntegrity, createStore, migrate } from "@xevnox/commerce-server";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { address, code, pool } from "./helpers.js";
import { stripeServer } from "./stripe-server.js";

/**
 * These tests kill a real server process with SIGKILL at the worst moments. Nothing in the server knows about them:
 * the moment is chosen from outside, with a lock in the database or a Stripe that stops answering.
 */
const DATABASE = process.env.TEST_DATABASE_URL ?? "postgres://xev:xev@127.0.0.1:5432/xevnox_test";
let stripe: Awaited<ReturnType<typeof stripeServer>>;
let keys: Awaited<ReturnType<typeof createStore>>;
let server: { process: ChildProcess; url: string; log: () => string };
let proxy: Awaited<ReturnType<typeof databaseProxy>>;
let shippingMethodId: string;
let n = 0;

async function start(database = DATABASE) {
  const child = spawn(process.execPath, [fileURLToPath(new URL("./fixtures/server.mjs", import.meta.url))], {
    env: { ...process.env, NODE_ENV: "test", DATABASE_URL: database, STRIPE_PORT: String(stripe.port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stderr!.on("data", (d) => {
    log += d;
  });
  const url = await new Promise<string>((resolve, reject) => {
    child.stdout!.on("data", (d) => {
      const found = String(d).match(/ready (\S+)/);
      if (found) resolve(found[1]!);
    });
    child.once("exit", (c) => reject(new Error(`server ended with ${c}: ${log}`)));
  });
  server = { process: child, url, log: () => log };
}
/** No signal handler, no "finally", no goodbye to the database. */
const kill = () =>
  new Promise<void>((done) => {
    server.process.once("exit", (_code, signal) => {
      expect(signal).toBe("SIGKILL");
      done();
    });
    server.process.kill("SIGKILL");
  });
async function until(what: string, check: () => Promise<unknown> | unknown, ms = 10_000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`never happened: ${what}\n${server.log()}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
/** Holds a lock from another connection while fn runs, so the server stands still exactly there. */
async function holding(
  sql: string,
  params: unknown[],
  waiting: string,
  fn: () => Promise<unknown>,
  work: (release: () => Promise<void>) => Promise<unknown>,
) {
  const blocker = await pool.connect();
  let open = true;
  const release = async () => {
    if (open) await blocker.query("ROLLBACK");
    open = false;
  };
  try {
    await blocker.query("BEGIN");
    await blocker.query(sql, params);
    const answer = fn();
    await until(
      `"${waiting}" waits for the lock`,
      async () =>
        (
          await rows("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1", [
            `${waiting}%`,
          ])
        ).length,
    );
    await work(release);
    await release();
    return await answer;
  } finally {
    await release();
    blocker.release();
  }
}
// The order counter is the last lock of the transaction that creates an order: stock has already been taken when it is reached.
const COUNTER = ["SELECT 1 FROM stores FOR NO KEY UPDATE", [], "WITH n AS (UPDATE stores SET order_counter"] as const;
/** Leases run out after a minute or two. The tests do not wait for that. */
const timePasses = () =>
  pool.query(
    `UPDATE payment_events SET next_attempt_at=now() WHERE status='received'; UPDATE payments SET next_check_at=now() WHERE status IN ('pending','succeeded'); UPDATE refunds SET next_check_at=now() WHERE status='pending'`,
  );
const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
const admin = () => createAdmin({ apiUrl: server.url, secretKey: keys.secretKey });
const shop = () => createCommerce({ apiUrl: server.url, publicKey: keys.publicKey, storage: memoryStorage() });
const stock = async (id: string) => (await rows("SELECT on_hand, reserved FROM variants WHERE product_id=$1", [id]))[0];

async function open() {
  const s = `crash-${++n}`;
  const product = await admin().products.create({
    title: s,
    slug: s,
    status: "active",
    variants: [{ sku: s, title: "Default", price: 1000, stock: 5 }],
  });
  const c = shop();
  await c.cart.add(product.id);
  const checkout = await c.checkout.create({ email: "crash@example.com", shippingAddress: address, shippingMethodId });
  const pay = await c.payments.create({ checkoutId: checkout.id, provider: "stripe" });
  stripe.pay(pay.providerRef);
  return { product, checkout, pay, event: stripe.event("payment_intent.succeeded", stripe.intents.get(pay.providerRef), `evt_${s}`) };
}
async function paid() {
  const o = await open();
  await stripe.send(server.url, o.event);
  const [order] = await rows("SELECT id FROM orders WHERE checkout_id=$1", [o.checkout.id]);
  return { ...o, orderId: order.id as string };
}
/** One order, one sale, one email: whatever happened in between. */
async function expectOneOrder(o: { checkout: { id: string }; product: { id: string } }) {
  const orders = await rows("SELECT id FROM orders WHERE checkout_id=$1", [o.checkout.id]);
  expect(orders).toHaveLength(1);
  expect(await stock(o.product.id)).toEqual({ on_hand: 4, reserved: 0 });
  expect(await rows("SELECT status FROM payments WHERE checkout_id=$1", [o.checkout.id])).toEqual([{ status: "succeeded" }]);
  expect(await rows("SELECT 1 FROM emails WHERE dedupe_key=$1", [`order:${orders[0].id}`])).toHaveLength(1);
  expect(await rows("SELECT 1 FROM events WHERE dedupe_key=$1", [`order.paid:${orders[0].id}`])).toHaveLength(1);
}

/** Sits between the server and PostgreSQL. When armed, a COMMIT reaches the database but its answer does not reach the server. */
async function databaseProxy() {
  const target = new URL(DATABASE);
  const state = { loseCommit: false, lost: 0 };
  const sockets = new Set<Socket>();
  const listener: Server = createServer((client) => {
    const upstream = connect(Number(target.port), target.hostname);
    for (const s of [client, upstream]) {
      sockets.add(s);
      s.on("error", () => undefined);
      s.on("close", () => {
        sockets.delete(s);
        client.destroy();
        upstream.destroy();
      });
    }
    let committing = false;
    client.on("data", (d) => {
      if (state.loseCommit && d.includes("COMMIT")) {
        state.loseCommit = false;
        committing = true;
      }
      upstream.write(d);
    });
    upstream.on("data", (d) => {
      if (!committing) return void client.write(d);
      state.lost++;
      client.destroy();
    });
  });
  await new Promise<void>((r) => listener.listen(0, "127.0.0.1", r));
  const url = new URL(DATABASE);
  url.port = String((listener.address() as { port: number }).port);
  return {
    url: url.href,
    state,
    close: () => {
      for (const s of sockets) s.destroy();
      listener.close();
    },
  };
}

beforeAll(async () => {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await migrate(pool);
  stripe = await stripeServer();
  proxy = await databaseProxy();
  keys = await createStore(pool, "Crash Store");
  await start();
  shippingMethodId = (await admin().shipping.create({ name: "Standard", country: "*", price: 200 })).id;
}, 30_000);
afterEach(async () => {
  stripe.control.hang = null;
  expect(await checkIntegrity(pool)).toEqual([]);
});
afterAll(async () => {
  server?.process.kill("SIGKILL");
  proxy?.close();
  stripe?.close();
  await pool.end();
});

describe("killing the server", () => {
  it("after a webhook was stored but before anything was done with it", async () => {
    const o = await open();
    stripe.control.hang = { path: /GET \/v1\/payment_intents\/pi/, when: "after" };
    const answer = stripe.send(server.url, o.event).catch(() => "no answer");
    await until("message stored", async () => (await rows("SELECT 1 FROM payment_events WHERE event_id=$1", [o.event.id])).length);
    await until("Stripe asked", () => stripe.control.requests.at(-1)?.includes(o.pay.providerRef));
    await kill();
    expect(await answer).toBe("no answer");
    expect(await rows("SELECT 1 FROM orders WHERE checkout_id=$1", [o.checkout.id])).toHaveLength(0);
    stripe.control.hang = null;
    await timePasses();
    await start(); // Starting is enough. Nobody has to send the message again.
    await until("order created", async () => (await rows("SELECT 1 FROM orders WHERE checkout_id=$1", [o.checkout.id])).length);
    // Stripe does send it again, because it never got an answer.
    expect((await stripe.send(server.url, o.event)).status).toBe(200);
    await expectOneOrder(o);
  });
  it("in the middle of the transaction that creates the order", async () => {
    const o = await open();
    const answer = await holding(COUNTER[0], [], COUNTER[2], () => stripe.send(server.url, o.event).catch(() => "no answer"), kill);
    expect(answer).toBe("no answer");
    await until(
      "database cleaned up",
      async () =>
        !(
          await rows(
            "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND query LIKE 'WITH n AS (UPDATE stores SET order_counter%'",
          )
        ).length,
    );
    expect(await stock(o.product.id)).toEqual({ on_hand: 5, reserved: 1 });
    expect(await rows("SELECT status FROM payments WHERE checkout_id=$1", [o.checkout.id])).toEqual([{ status: "pending" }]);
    await timePasses();
    await start();
    await until("order created", async () => (await rows("SELECT 1 FROM orders WHERE checkout_id=$1", [o.checkout.id])).length);
    await expectOneOrder(o);
  });
  it("after Stripe has booked a refund but before we have heard of it", async () => {
    const o = await paid();
    stripe.control.hang = { path: /POST \/v1\/refunds/, when: "after" };
    const answer = code(admin().orders.refund(o.orderId, { amount: 500 }, "crash-refund"));
    await until("refund booked", () => [...stripe.refunds.values()].some((r) => r.payment_intent === o.pay.providerRef));
    await kill();
    expect(await answer).toBe("NETWORK_ERROR");
    expect(
      await rows("SELECT r.status, r.provider_ref FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.order_id=$1", [o.orderId]),
    ).toEqual([{ status: "pending", provider_ref: null }]);
    stripe.control.hang = null;
    await timePasses();
    await start();
    await until("refund settled", async () => (await admin().orders.get(o.orderId)).refunded === 500);
    // The same request again, as a nervous member of staff would send it.
    expect((await admin().orders.refund(o.orderId, { amount: 500 }, "crash-refund")).status).toBe("succeeded");
    expect([...stripe.refunds.values()].filter((r) => r.payment_intent === o.pay.providerRef)).toHaveLength(1);
  });
  it("between the refund and the stock of a cancelled order", async () => {
    const o = await paid();
    const answer = await holding(
      "SELECT 1 FROM stock_levels WHERE variant_id=(SELECT id FROM variants WHERE product_id=$1) FOR UPDATE",
      [o.product.id],
      "INSERT INTO stock_levels",
      () => code(admin().orders.update(o.orderId, { status: "cancelled" })),
      kill,
    );
    expect(answer).toBe("NETWORK_ERROR");
    await start();
    await until("order cancelled", async () => (await admin().orders.get(o.orderId)).status === "cancelled");
    expect(await admin().orders.get(o.orderId)).toMatchObject({ refunded: 1200, paymentStatus: "refunded" });
    expect(await stock(o.product.id)).toEqual({ on_hand: 5, reserved: 0 });
    expect([...stripe.refunds.values()].filter((r) => r.payment_intent === o.pay.providerRef)).toHaveLength(1);
  });
  it("while Stripe is creating the payment", async () => {
    const s = `crash-${++n}`;
    const product = await admin().products.create({
      title: s,
      slug: s,
      status: "active",
      variants: [{ sku: s, title: "Default", price: 1000, stock: 5 }],
    });
    const storage = memoryStorage();
    const first = createCommerce({ apiUrl: server.url, publicKey: keys.publicKey, storage });
    await first.cart.add(product.id);
    const checkout = await first.checkout.create({ email: "crash@example.com", shippingAddress: address, shippingMethodId });
    stripe.control.hang = { path: /POST \/v1\/payment_intents$/, when: "after" };
    const before = stripe.intents.size;
    const answer = code(first.payments.create({ checkoutId: checkout.id, provider: "stripe" }));
    await until("payment created at Stripe", () => stripe.intents.size > before);
    await kill();
    expect(await answer).toBe("NETWORK_ERROR");
    stripe.control.hang = null;
    await start();
    // The customer presses the button again.
    const again = createCommerce({ apiUrl: server.url, publicKey: keys.publicKey, storage });
    const pay = await again.payments.create({ checkoutId: checkout.id, provider: "stripe" });
    expect(stripe.intents.size).toBe(before + 1);
    stripe.pay(pay.providerRef);
    expect((await again.payments.verify(checkout.id)).status).toBe("completed");
  });
  it("while a checkout reserves stock", async () => {
    const s = `crash-${++n}`;
    const product = await admin().products.create({
      title: s,
      slug: s,
      status: "active",
      variants: [{ sku: s, title: "Default", price: 1000, stock: 5 }],
    });
    const c = shop();
    await c.cart.add(product.id);
    const answer = await holding(
      "LOCK TABLE events IN ACCESS EXCLUSIVE MODE",
      [],
      "WITH added AS (", // the statement that writes events
      () => code(c.checkout.create({ email: "crash@example.com", shippingAddress: address, shippingMethodId })),
      kill,
    );
    expect(answer).toBe("NETWORK_ERROR");
    await until("reservation rolled back", async () => (await stock(product.id)).reserved === 0);
    await start();
  });
});

describe("losing an answer", () => {
  it("from the database: the commit worked, but the server never learns it", async () => {
    await kill();
    await start(proxy.url);
    const o = await open();
    // The message is stored first. Then the answer to the commit of the transaction that creates the order gets lost.
    const answer = (await holding(
      COUNTER[0],
      [],
      COUNTER[2],
      () => stripe.send(server.url, o.event),
      async () => {
        proxy.state.loseCommit = true;
      },
    )) as Response;
    expect(answer.status).toBe(200);
    expect(proxy.state.lost).toBe(1);
    // The order is there, and the server still believes that something went wrong.
    expect(await rows("SELECT 1 FROM orders WHERE checkout_id=$1", [o.checkout.id])).toHaveLength(1);
    expect(await rows("SELECT status FROM payment_events WHERE event_id=$1", [o.event.id])).toEqual([{ status: "received" }]);
    await timePasses();
    await kill();
    await start();
    await until(
      "message finished",
      async () => (await rows("SELECT 1 FROM payment_events WHERE event_id=$1 AND status='processed'", [o.event.id])).length,
    );
    await expectOneOrder(o);
  });
  it("to the provider: it gives up waiting, and sends the message again while the first one is still being handled", async () => {
    const o = await open();
    const { body, headers } = stripe.sign(o.event);
    const hasty = () =>
      fetch(`${server.url}/webhooks/stripe`, { method: "POST", body, headers, signal: AbortSignal.timeout(500) }).catch((e) => e.name);
    const first = await holding(COUNTER[0], [], COUNTER[2], hasty, async () => {
      // At once, without waiting for the first.
      expect(await Promise.all([1, 2, 3].map(() => stripe.send(server.url, o.event).then((r) => r.status)))).toEqual([200, 200, 200]);
      await new Promise((r) => setTimeout(r, 600));
    });
    expect(first).toBe("TimeoutError");
    await until("order created", async () => (await rows("SELECT 1 FROM orders WHERE checkout_id=$1", [o.checkout.id])).length);
    await expectOneOrder(o);
  });
});

describe("stopping politely", () => {
  it("finishes the request it is working on and leaves with code 0", async () => {
    const o = await open();
    let exit: Promise<number | null> | undefined;
    const answer = (await holding(
      COUNTER[0],
      [],
      COUNTER[2],
      () => stripe.send(server.url, o.event),
      async () => {
        exit = new Promise((r) => server.process.once("exit", r));
        server.process.kill("SIGTERM");
        await new Promise((r) => setTimeout(r, 200));
        // New visitors go to another server, the open request is still answered.
        expect(
          await fetch(`${server.url}/health/live`).then(
            (r) => r.status,
            () => "refused",
          ),
        ).not.toBe(200);
      },
    )) as Response;
    expect(answer.status).toBe(200);
    expect(await exit).toBe(0);
    await expectOneOrder(o);
  });
});
