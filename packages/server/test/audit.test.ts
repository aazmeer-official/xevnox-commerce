import { createAdmin } from "@xevnox/commerce/admin";
import { type CreateIntentInput, checkIntegrity, createStore, type Intent, migrate, type PaymentProvider } from "@xevnox/commerce-server";
import { stripeProvider } from "@xevnox/commerce-stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "../dist/db.js";
import { useDownload } from "../dist/orders.js";
import { fakeStripe } from "./fake-stripe.js";
import { address, code, type Env, pool, setup } from "./helpers.js";

/** Regression tests for the independent audit of 1 January 2027. The numbers F-01 to F-07 are the ones in its report. */
const calls: CreateIntentInput[] = [];
const answers = new Map<string, Partial<Intent>>();
let respond: (i: CreateIntentInput, ref: string) => Promise<Partial<Intent>> = async () => ({});
/** A gateway like JazzCash and Easypaisa: we choose the reference, and it cannot recognise a repeated request. */
const wallet: PaymentProvider = {
  name: "wallet",
  cancellable: false,
  reference: (key) => `W${key}`,
  async createIntent(i) {
    calls.push(i);
    const ref = `W${i.idempotencyKey}`;
    return { ref, clientSecret: "", status: "pending", amount: i.amount, currency: i.currency, ...(await respond(i, ref)) };
  },
  async retrieveIntent(ref) {
    return { ref, clientSecret: "", status: "pending", amount: 1200, currency: "usd", ...answers.get(ref) };
  },
  async cancelIntent(ref) {
    return answers.get(ref)?.status ?? "pending";
  },
};
let env: Env;
const rows = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  env = await setup({ providers: [wallet] });
});
beforeEach(() => {
  calls.length = 0;
  answers.clear();
  respond = async () => ({});
});
afterAll(() => env.teardown());

async function checkout() {
  const c = env.shop();
  const product = await env.product(5, 1000);
  await c.cart.add(product.id);
  const co = await c.checkout.create({ email: "a@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
  const pay = () => c.payments.create({ checkoutId: co.id, provider: "wallet" });
  return { c, co, product, pay };
}

describe("F-01: a payment that is started twice at the same moment", () => {
  /** Holds every UPDATE of payments after it has taken its snapshot, which is the worst possible moment. */
  async function together(n: number, work: () => Promise<unknown>) {
    await pool.query(`CREATE OR REPLACE FUNCTION test_gate() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock_shared(4711); RETURN NULL; END $$;
      CREATE TRIGGER test_gate BEFORE UPDATE ON payments FOR EACH STATEMENT EXECUTE FUNCTION test_gate()`);
    const gate = await pool.connect();
    try {
      await gate.query("SELECT pg_advisory_lock(4711)");
      const all = Promise.allSettled(Array.from({ length: n }, work));
      await expect
        .poll(async () => (await rows("SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND NOT granted"))[0].n, {
          timeout: 5000,
        })
        .toBe(n);
      await gate.query("SELECT pg_advisory_unlock(4711)");
      return await all;
    } finally {
      gate.release();
      await pool.query("DROP TRIGGER test_gate ON payments; DROP FUNCTION test_gate()");
    }
  }
  it("asks the gateway for the money exactly once", async () => {
    const { pay, co } = await checkout();
    const done = await together(6, pay);
    expect(done.map((d) => d.status)).toEqual(Array(6).fill("fulfilled"));
    expect(calls).toHaveLength(6);
    expect(calls.filter((i) => !i.repeated)).toHaveLength(1);
    expect(new Set(calls.map((i) => i.idempotencyKey)).size).toBe(1);
    expect(await rows("SELECT status FROM payments WHERE checkout_id=$1", [co.id])).toEqual([{ status: "pending" }]);
  });
});

describe("F-01: a request that got lost", () => {
  const data = async (id: string) => (await rows("SELECT data FROM payments WHERE id=$1", [id]))[0].data;
  const withNumber = (c: ReturnType<typeof env.shop>, checkoutId: string) =>
    c.payments.create({ checkoutId, provider: "wallet", details: { mobileNumber: "03001234567" } });
  it("is only looked at again after a timeout, and becomes one order when the answer was late", async () => {
    const { c, co, pay } = await checkout();
    respond = async () => {
      throw Object.assign(new Error("fetch failed"), { cause: { code: "UND_ERR_HEADERS_TIMEOUT" } });
    };
    expect(await code(pay())).toBe("UNAVAILABLE");
    respond = async () => ({});
    const again = await withNumber(c, co.id);
    expect(calls.map((i) => i.repeated)).toEqual([false, true]);
    answers.set(again.providerRef, { status: "succeeded" });
    await Promise.all([c.payments.verify(co.id), c.payments.verify(co.id), c.payments.verify(co.id)]);
    expect(await rows("SELECT status FROM payments WHERE checkout_id=$1", [co.id])).toEqual([{ status: "succeeded" }]);
    expect(await rows("SELECT count(*)::int AS n FROM orders WHERE checkout_id=$1", [co.id])).toEqual([{ n: 1 }]);
  });
  it("does not count when there was no connection, so the customer can simply try again", async () => {
    const { pay } = await checkout();
    respond = async () => {
      throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    };
    expect(await code(pay())).toBe("UNAVAILABLE");
    respond = async () => ({});
    const { id } = await pay();
    expect(calls.map((i) => i.repeated)).toEqual([false, false]);
    expect(calls[0]!.idempotencyKey).toBe(calls[1]!.idempotencyKey);
    expect(await data(id!)).toMatchObject({ requested: true, answered: true });
  });
  it("does not block the customer forever when the server died, and the old request still counts if it is paid", async () => {
    const { c, co, pay } = await checkout();
    const { id: first, providerRef: old } = await pay();
    // What a server leaves behind that stops between our note and the answer.
    const died = (ago: string) =>
      pool.query("UPDATE payments SET data=jsonb_build_object('requested',true,'requestedAt',now()-$2::interval) WHERE id=$1", [
        first,
        ago,
      ]);
    await died("30 seconds");
    await withNumber(c, co.id);
    expect(calls.map((i) => i.repeated)).toEqual([false, true]); // Perhaps it is still on its way.
    await died("3 minutes");
    await pay(); // A page that only looks, without the customer's number, changes nothing.
    expect(calls.at(-1)!.repeated).toBe(true);
    const second = await withNumber(c, co.id);
    expect(second.id).not.toBe(first);
    expect(calls.at(-1)).toMatchObject({ repeated: false, idempotencyKey: second.id });
    expect(await rows("SELECT status, watch_until IS NOT NULL AS watched FROM payments WHERE id=$1", [first])).toEqual([
      { status: "cancelled", watched: true },
    ]);
    // Both are confirmed on the phone: one order, and the second payment is surplus that staff send back.
    for (const ref of [old, second.providerRef]) answers.set(ref, { status: "succeeded" });
    await Promise.all([env.payments.sync("wallet", old), env.payments.sync("wallet", second.providerRef)]);
    expect(await rows("SELECT count(*)::int AS n FROM orders WHERE checkout_id=$1", [co.id])).toEqual([{ n: 1 }]);
    expect(await rows("SELECT count(*)::int AS n FROM payments WHERE checkout_id=$1 AND order_id IS NOT NULL", [co.id])).toEqual([
      { n: 1 },
    ]);
    expect(await rows("SELECT amount, direction FROM manual_transfers WHERE direction='out'")).toEqual([
      { amount: 1200, direction: "out" },
    ]);
  });
});

describe("F-02: files of another store", () => {
  /** An order for a file in a store of its own, with the link that the email would carry. */
  async function sale(name: string) {
    const keys = await createStore(pool, name);
    const admin = createAdmin({ apiUrl: env.url, secretKey: keys.secretKey });
    const product = await admin.products.create({
      title: name,
      slug: "book",
      kind: "digital",
      status: "active",
      variants: [{ sku: "B", title: "PDF", price: 900 }],
    });
    await pool.query(
      "INSERT INTO digital_files (id,store_id,variant_id,storage_key,filename,content_type,size) VALUES ($1,$2,$3,$1,$4,'application/pdf',1)",
      [`file_${name}`, keys.storeId, product.variants[0]!.id, `${name}.pdf`],
    );
    const c = env.shop(keys.publicKey);
    await c.cart.add(product.id);
    const co = await c.checkout.create({ email: "a@example.com", billingAddress: address });
    await c.payments.create({ checkoutId: co.id, provider: "mock" });
    await c.payments.mockComplete(co.id);
    await c.payments.verify(co.id);
    const [order] = await rows("SELECT id FROM orders WHERE checkout_id=$1", [co.id]);
    return { storeId: keys.storeId, orderId: order.id as string, fileId: `file_${name}` };
  }
  const link = (storeId: string, orderId: string, fileId: string) =>
    pool.query(
      "INSERT INTO downloads (store_id,order_id,file_id,token_hash,remaining,expires_at) VALUES ($1,$2,$3,$4,5,now()+interval '1 day')",
      [storeId, orderId, fileId, sha256(`${orderId}${fileId}`)],
    );
  it("cannot be linked to an order, nor downloaded; own files can, until they are deleted", async () => {
    const [a, b] = [await sale("A"), await sale("B")];
    await expect(link(a.storeId, a.orderId, b.fileId)).rejects.toMatchObject({ code: "23503", constraint: "downloads_file" });
    await expect(link(b.storeId, a.orderId, b.fileId)).rejects.toMatchObject({ code: "23503" });
    expect(await code(useDownload(pool, a))).toBe("OK");
    expect(await code(useDownload(pool, { ...a, storeId: b.storeId }))).toBe("NOT_FOUND");
    expect(await code(useDownload(pool, { ...a, fileId: b.fileId }))).toBe("NOT_FOUND");
    await pool.query("DELETE FROM digital_files WHERE id=$1", [a.fileId]);
    expect(await rows("SELECT store_id FROM downloads WHERE file_id IN ($1,$2)", [a.fileId, b.fileId])).toEqual([{ store_id: b.storeId }]);
  });
  it("are found before an existing database is migrated, and rightful downloads stay", async () => {
    const [a, b] = [await sale("C"), await sale("D")];
    // Back to version 007, as the comment in the migration describes.
    await pool.query(`ALTER TABLE downloads DROP CONSTRAINT downloads_file; ALTER TABLE payments DROP CONSTRAINT payments_order;
      DROP INDEX downloads_by_file; ALTER TABLE digital_files DROP CONSTRAINT digital_files_store_id; ALTER TABLE orders DROP CONSTRAINT orders_of_checkout;
      ALTER TABLE downloads ADD CONSTRAINT downloads_file_id_fkey FOREIGN KEY (file_id) REFERENCES digital_files ON DELETE CASCADE;
      ALTER TABLE payments ADD CONSTRAINT payments_order FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id);
      DELETE FROM migrations WHERE name='008_audit.sql'`);
    await link(a.storeId, a.orderId, b.fileId); // The old rules accept it: this is the finding itself.
    expect(await code(useDownload(pool, { ...a, fileId: b.fileId }))).toBe("NOT_FOUND"); // The query refuses it even so.
    await expect(migrate(pool)).rejects.toThrow("A download belongs to one store and its file to another");
    await pool.query("DELETE FROM downloads WHERE store_id=$1 AND file_id=$2", [a.storeId, b.fileId]);
    expect(await migrate(pool)).toEqual(["008_audit.sql"]);
    expect(await code(useDownload(pool, a))).toBe("OK");
    await expect(link(a.storeId, a.orderId, b.fileId)).rejects.toMatchObject({ code: "23503" });
  });
});

describe("F-03: a payment and its order", () => {
  it("always belong to the same checkout, while surplus money belongs to no order", async () => {
    const [a, b] = [await env.buy(env.shop(), (await env.product(5)).id), await env.buy(env.shop(), (await env.product(5)).id)];
    const move = (order: string | null) => pool.query("UPDATE payments SET order_id=$1 WHERE id=$2", [order, b.paymentId]);
    await expect(move(a.id)).rejects.toMatchObject({ code: "23503", constraint: "payments_order" });
    await move(null);
    await move(b.id);
    expect(await checkIntegrity(pool)).toEqual([]);
  });
});

describe("F-04: a refund that is continued after Stripe has forgotten its key", () => {
  const start = async (run: string) => {
    const stripe = fakeStripe("whsec_test_only", run);
    const provider = stripeProvider({ secretKey: "sk_test_x", webhookSecret: "whsec_test_only", client: stripe.client });
    const { ref } = await provider.createIntent({ amount: 100_000, currency: "usd", idempotencyKey: "pay", metadata: {} } as any);
    stripe.pay(ref);
    /** A new provider each time, like a server that was started again. */
    const refund = (n: number) =>
      stripeProvider({ secretKey: "sk_test_x", webhookSecret: "whsec_test_only", client: stripe.client }).refund!({
        ref,
        amount: 1,
        currency: "usd",
        idempotencyKey: `re_${n}`,
      });
    return { stripe, refund, made: () => stripe.state.calls.createRefund };
  };
  it("is found on the first page and on any other, and a new one is still made", async () => {
    const { refund, made } = await start("a");
    const first = await refund(0);
    for (let n = 1; n <= 120; n++) await refund(n);
    expect(made()).toBe(121);
    const last = await refund(120);
    expect(await refund(0)).toMatchObject({ ref: first.ref });
    expect(await refund(120)).toMatchObject({ ref: last.ref });
    expect(made()).toBe(121);
    expect((await refund(121)).ref).not.toBe(first.ref);
    expect(made()).toBe(122);
  });
  it("is found after an answer that never came", async () => {
    const { stripe, refund, made } = await start("b");
    stripe.state.refund = new Error("timeout");
    stripe.state.loseRefundAnswer = true;
    await expect(refund(0)).rejects.toThrow("timeout");
    stripe.state.refund = { status: "succeeded" };
    expect(await refund(0)).toMatchObject({ status: "succeeded" });
    expect(made()).toBe(1);
  });
});

describe("F-07: a gateway that says paid", () => {
  const order = async (c: ReturnType<typeof env.shop>, id: string) => (await c.checkout.get(id)).order;
  it.each([
    ["the amount", { amount: null }],
    ["its signature", { incomplete: "its signature" }],
  ])("is not believed when it leaves out %s, and staff hear about it once", async (what, answer) => {
    const { c, co, pay } = await checkout();
    const { providerRef, id } = await pay();
    answers.set(providerRef, { status: "succeeded", ...answer });
    await pool.query("UPDATE stores SET alert_email='staff@example.com' WHERE id=$1", [env.keys.storeId]);
    for (let i = 0; i < 3; i++) await c.payments.verify(co.id);
    expect(await order(c, co.id)).toBeNull();
    const mails = await rows("SELECT data->>'text' AS text FROM emails WHERE dedupe_key=$1", [`incomplete:${id}`]);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(what);
    answers.set(providerRef, { status: "succeeded" }); // The next answer is whole.
    await c.payments.verify(co.id);
    expect(await order(c, co.id)).not.toBeNull();
  });
  it.each([
    ["another amount", { amount: 1 }],
    ["another currency", { currency: "pkr" }],
    ["another reference", { ref: "Wsomething" }],
    ["another payment of ours", { paymentId: "pay_other" }],
  ])("is refused when it is about %s", async (_, answer) => {
    const { c, co, pay } = await checkout();
    answers.set((await pay()).providerRef, { status: "succeeded", ...answer });
    expect(await code(c.payments.verify(co.id))).toBe("PAYMENT_FAILED");
    expect(await order(c, co.id)).toBeNull();
  });
});
