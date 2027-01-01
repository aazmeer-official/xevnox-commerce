import { execFileSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { easypaisaPlugin, toPaisa, toRupees } from "@xevnox/commerce-easypaisa";
import { hashMatches, inquiryStatus, jazzcashPlugin, jazzTime, secureHash } from "@xevnox/commerce-jazzcash";
import { checkIntegrity } from "@xevnox/commerce-server";
import { smtpEmail, smtpPlugin } from "@xevnox/commerce-smtp";
import { SMTPServer, type SMTPServerOptions } from "smtp-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { address, code, type Env, pool, setup } from "./helpers.js";

/**
 * Local stand-ins that speak the documented formats and check the requests as strictly as the documentation allows.
 * They show that our side is right. They say nothing about a real merchant account: that needs credentials.
 */
const SALT = "0F5DD14AE2";
const jazz = {
  transactions: new Map<string, { status: string; amount: string; cnic?: string; code: string }>(),
  seen: [] as any[],
  next: "approve" as "approve" | "decline" | "ask" | "lost" | "strange",
  salt: SALT,
  /** Fields that replace the right ones in the next answers, and whether those are signed. */
  other: {} as Record<string, string | undefined>,
  signs: true,
};
const easy = {
  transactions: new Map<string, { status: string; amount: string; token?: string }>(),
  seen: [] as any[],
  next: "approve" as "approve" | "slow" | "poor" | "broken",
  /** Fields that replace the right ones in the next answers. */
  other: {} as Record<string, string | undefined>,
};
const signed = (fields: Record<string, string | undefined>, salt = SALT, sign = true) => ({
  ...fields,
  ...(sign && { pp_SecureHash: secureHash(fields, salt).toUpperCase() }),
});
const gateway = createServer(async (req, res) => {
  let text = "";
  for await (const chunk of req) text += chunk;
  const body = JSON.parse(text);
  const json = (v: object) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
  if (req.url!.startsWith("/jazz")) {
    jazz.seen.push({ url: req.url, body });
    if (!hashMatches(body, SALT) || body.pp_Password !== "jazz-pass")
      return json({ pp_ResponseCode: "115", pp_ResponseMessage: "Invalid hash received." });
    const t = jazz.transactions.get(body.pp_TxnRefNo);
    if (req.url === "/jazz/inquiry")
      return json(
        t
          ? signed(
              {
                pp_ResponseCode: "000",
                pp_ResponseMessage: "Request completed",
                pp_PaymentResponseCode: t.code,
                pp_PaymentResponseMessage: t.status === "Failed" ? "Insufficient balance" : t.status,
                pp_Status: t.status,
                pp_RetreivalReferenceNo: "1",
                ...jazz.other,
              },
              jazz.salt,
              jazz.signs,
            )
          : { pp_ResponseCode: "101", pp_ResponseMessage: "No record found" },
      );
    if (t) return json({ pp_ResponseCode: "110", pp_ResponseMessage: "Duplicate pp_TxnRefNo" });
    const state = {
      approve: ["Completed", "121"],
      decline: ["Failed", "999"],
      ask: ["Pending", "124"],
      lost: ["Completed", "121"],
      strange: ["Something new", "777"],
    }[jazz.next]!;
    jazz.transactions.set(body.pp_TxnRefNo, { status: state[0]!, code: state[1]!, amount: body.pp_Amount, cnic: body.pp_CNIC });
    if (jazz.next === "lost") return req.socket.destroy();
    return json(
      signed({
        pp_ResponseCode: jazz.next === "decline" ? "999" : jazz.next === "ask" ? "124" : "000",
        pp_ResponseMessage: jazz.next === "decline" ? "Insufficient balance" : "OK",
        pp_TxnRefNo: body.pp_TxnRefNo,
      }),
    );
  }
  easy.seen.push({ url: req.url, body, credentials: req.headers.credentials });
  if (req.headers.credentials !== Buffer.from("easy-user:easy-pass").toString("base64"))
    return json({ responseCode: "0010", responseDesc: "INVALID CREDENTIALS" });
  const t = easy.transactions.get(body.orderId);
  if (req.url === "/easy/inquire-transaction")
    return json(
      t
        ? {
            orderId: body.orderId,
            storeId: body.storeId,
            transactionStatus: t.status,
            transactionAmount: t.amount,
            responseCode: "0000",
            ...(t.token && { paymentToken: t.token, paymentTokenExpiryDateTime: "x" }),
            ...easy.other,
          }
        : { responseCode: "0003", responseDesc: "INVALID ORDER ID" },
    );
  if (t) return json({ responseCode: "0003", responseDesc: "INVALID ORDER ID" });
  if (easy.next === "broken") return res.writeHead(502).end("bad gateway");
  if (easy.next === "poor") return json({ responseCode: "0013", responseDesc: "LOW BALANCE" });
  if (body.transactionType === "OTC") {
    easy.transactions.set(body.orderId, { status: "PENDING", amount: body.transactionAmount, token: "98765432" });
    return json({ orderId: body.orderId, paymentToken: "98765432", responseCode: "0000", responseDesc: "SUCCESS" });
  }
  easy.transactions.set(body.orderId, { status: easy.next === "slow" ? "PENDING" : "PAID", amount: body.transactionAmount });
  if (easy.next === "slow") return; // The customer has not looked at the phone yet.
  return json({ orderId: body.orderId, storeId: body.storeId, transactionId: "1", responseCode: "0000", responseDesc: "SUCCESS" });
});
let env: Env;
let base: string;
beforeAll(async () => {
  await new Promise<void>((r) => gateway.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  env = await setup(
    {
      publicUrl: "https://api.example.pk",
      plugins: [
        jazzcashPlugin({
          merchantId: "MC123",
          password: "jazz-pass",
          integritySalt: SALT,
          environment: "sandbox",
          methods: ["wallet", "page"],
          urls: { wallet: `${base}/jazz/wallet`, inquiry: `${base}/jazz/inquiry` },
        }),
        easypaisaPlugin({
          storeId: "77",
          accountNumber: "123456",
          username: "easy-user",
          password: "easy-pass",
          environment: "staging",
          methods: ["account", "shop"],
          baseUrl: `${base}/easy`,
        }),
      ],
    },
    { currency: "pkr" },
  );
  await pool.query("UPDATE stores SET payment_return_url='https://shop.example.pk/pay'");
});
afterAll(async () => {
  expect(await checkIntegrity(pool)).toEqual([]);
  gateway.closeAllConnections();
  gateway.close();
  await env.teardown();
});
async function open(price = 99_950) {
  const c = env.shop();
  const product = await env.product(5, price);
  await c.cart.add(product.id);
  const checkout = await c.checkout.create({ email: "pk@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId });
  return { c, checkout, product };
}
const state = async (checkoutId: string) =>
  (await pool.query("SELECT status, provider_ref, failure, data FROM payments WHERE checkout_id=$1 ORDER BY created_at", [checkoutId]))
    .rows;

describe("JazzCash", () => {
  const mine = { mobileNumber: "0300-1234567", cnicLast6: "345678" };
  it("makes the secure hash exactly like the example in JazzCash's documentation", () => {
    const fields = { pp_Amount: "2995", pp_MerchantID: "MER123", pp_OrderInfo: "A48cvE28" };
    expect(secureHash(fields, SALT)).toBe("c7689cda7474eb1adcd343fd0c0b676bad0ba66361cc46db589bdb0da4c1c867");
    // Empty fields, unrelated fields and the hash itself are left out.
    expect(secureHash({ ...fields, pp_Description: "", other: "x", pp_SecureHash: "y" }, SALT)).toBe(secureHash(fields, SALT));
    expect(jazzTime(new Date("2026-12-31T20:30:05Z"))).toBe("20270101013005");
  });
  it("is paid with the wallet, in one request that carries paisa and a short reference", async () => {
    const o = await open();
    jazz.next = "approve";
    jazz.seen.length = 0;
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine });
    expect(pay.status).toBe("succeeded");
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
    const wallet = jazz.seen.filter((r) => r.url === "/jazz/wallet");
    expect(wallet).toHaveLength(1);
    expect(wallet[0].body).toMatchObject({
      pp_TxnType: "MWALLET",
      pp_Amount: String(o.checkout.total),
      pp_TxnCurrency: "PKR",
      pp_MobileNumber: "03001234567",
      pp_CNIC: "345678",
      pp_Version: "1.1",
    });
    expect(wallet[0].body.pp_TxnRefNo).toMatch(/^[A-Z0-9]{1,20}$/);
    // The CNIC digits and the password go to JazzCash and nowhere else.
    const dump = JSON.stringify(
      (
        await Promise.all(["payments", "checkouts", "events", "audit_logs", "payment_events"].map((t) => pool.query(`SELECT * FROM ${t}`)))
      ).map((r) => r.rows),
    );
    expect(dump).not.toMatch(/345678|jazz-pass/);
  });
  it("asks for the right input before anything is sent", async () => {
    const o = await open();
    jazz.seen.length = 0;
    expect(
      await code(
        o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: { mobileNumber: "12345", cnicLast6: "1" } }),
      ),
    ).toBe("VALIDATION_ERROR");
    expect(jazz.seen).toHaveLength(0);
    jazz.next = "approve";
    expect(
      (
        await o.c.payments.create({
          checkoutId: o.checkout.id,
          provider: "jazzcash",
          details: { ...mine, mobileNumber: "+92 300 1234567" },
        })
      ).status,
    ).toBe("succeeded");
    expect((await env.shop().store.get()).paymentMethods.find((m) => m.name === "jazzcash")!.fields.map((f) => f.name)).toEqual([
      "mobileNumber",
      "cnicLast6",
    ]);
  });
  it("tells the customer why it was declined, and a new try is a new transaction", async () => {
    const o = await open();
    jazz.next = "decline";
    expect(await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine })).toMatchObject({
      status: "failed",
      failure: "Insufficient balance",
    });
    jazz.next = "approve";
    expect((await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine })).status).toBe("succeeded");
    const payments = await state(o.checkout.id);
    expect(payments.map((p) => p.status)).toEqual(["failed", "succeeded"]);
    expect(payments[0].provider_ref).not.toBe(payments[1].provider_ref);
  });
  it("does not ask for the money twice when the answer is lost or the button is pressed again", async () => {
    const o = await open();
    jazz.next = "lost";
    jazz.seen.length = 0;
    await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine }).catch(() => undefined);
    const again = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine });
    expect(again.status).toBe("succeeded");
    expect(jazz.seen.filter((r) => r.url === "/jazz/wallet")).toHaveLength(1);
  });
  it("waits for a confirmation in the app and finds it by asking", async () => {
    const o = await open();
    jazz.next = "ask";
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine });
    expect(pay.status).toBe("pending");
    Object.assign(jazz.transactions.get(pay.providerRef)!, { status: "Completed", code: "121" });
    await pool.query("UPDATE payments SET next_check_at=now() WHERE id=$1", [pay.id]);
    await env.payments.work();
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
  });
  it.each([
    ["has no signature", {}, false],
    ["has no payment code", { pp_PaymentResponseCode: "" }, true],
    ["is about another transaction", { pp_TxnRefNo: "W000" }, true],
    ["is about another merchant", { pp_MerchantID: "MC999" }, true],
    ["is in another currency", { pp_TxnCurrency: "USD" }, true],
    ["states another amount", { pp_Amount: "100" }, true],
  ])("does not create an order from an answer that %s", async (_, other, signs) => {
    const o = await open();
    jazz.next = "ask";
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine });
    Object.assign(jazz.transactions.get(pay.providerRef)!, { status: "Completed", code: "121" });
    Object.assign(jazz, { other, signs });
    await o.c.payments.verify(o.checkout.id).catch(() => undefined);
    Object.assign(jazz, { other: {}, signs: true });
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
  });
  it("does not believe an answer that is signed with another key", async () => {
    const o = await open();
    jazz.next = "ask";
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine });
    Object.assign(jazz.transactions.get(pay.providerRef)!, { status: "Completed", code: "121" });
    jazz.salt = "SOMEBODY-ELSE";
    await o.c.payments.verify(o.checkout.id).catch(() => undefined);
    await pool.query("UPDATE payments SET next_check_at=now() WHERE id=$1", [pay.id]);
    await env.payments.work();
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
    expect((await state(o.checkout.id))[0].status).toBe("pending");
    jazz.salt = SALT;
    expect((await o.c.payments.verify(o.checkout.id)).status).toBe("completed");
  });
  it("never reads an answer it does not know as paid", () => {
    expect(inquiryStatus({ pp_ResponseCode: "000", pp_ResponseMessage: "Request completed" })).toBe("pending");
    expect(inquiryStatus({ pp_ResponseCode: "000", pp_Status: "Something new" })).toBe("pending");
    expect(inquiryStatus({ pp_Status: "Completed", pp_PaymentResponseCode: "124" })).toBe("pending");
    expect(inquiryStatus({ status: "Completed" })).toBe("pending"); // Without a payment code.
    expect(inquiryStatus({ status: "Completed", pp_PaymentResponseCode: "121" })).toBe("succeeded");
    expect(inquiryStatus({ pp_Status: "Reversed" })).toBe("reversed");
    expect(inquiryStatus({})).toBe("pending");
  });
  it("sends customers to the card page with a signed form, and believes the inquiry, not the way back", async () => {
    const o = await open();
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash-page" });
    if (pay.action?.type !== "form") throw new Error("no form");
    expect(pay.action.url).toBe("https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/");
    expect(hashMatches(pay.action.fields, SALT)).toBe(true);
    expect(pay.action.fields.pp_ReturnURL).toBe("https://api.example.pk/payments/jazzcash-page/return");
    expect(JSON.stringify(pay.action.fields)).not.toContain(SALT);
    const back = (fields: Record<string, string>) =>
      fetch(`${env.url}/payments/jazzcash-page/return`, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(fields),
      });
    const success = {
      pp_ResponseCode: "000",
      pp_ResponseMessage: "Thank you",
      pp_TxnRefNo: pay.providerRef,
      pp_Amount: String(o.checkout.total),
      pp_TxnCurrency: "PKR",
    };
    // Written by the customer.
    expect((await back({ ...success, pp_SecureHash: "0".repeat(64) })).status).toBe(401);
    // Really signed, but JazzCash itself knows of no payment yet.
    const res = await back(signed(success));
    expect([res.status, res.headers.get("location")]).toEqual([303, `https://shop.example.pk/pay?checkout=${o.checkout.id}`]);
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
    // Another amount with a valid signature, for example from a cheaper payment.
    await back(signed({ ...success, pp_Amount: "100" }));
    expect((await state(o.checkout.id))[0]).toMatchObject({ status: "failed", failure: "The provider reported a different amount" });
  });
  it("finishes the order when the page reports a payment that the inquiry confirms, once", async () => {
    const o = await open();
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash-page" });
    jazz.transactions.set(pay.providerRef, { status: "Completed", code: "121", amount: String(o.checkout.total) });
    const message = JSON.stringify(
      signed({ pp_ResponseCode: "000", pp_TxnRefNo: pay.providerRef, pp_Amount: String(o.checkout.total), pp_TxnCurrency: "PKR" }),
    );
    const answers = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        fetch(`${env.url}/webhooks/jazzcash-page`, { method: "POST", headers: { "content-type": "application/json" }, body: message }).then(
          (r) => r.json(),
        ),
      ),
    );
    expect(answers).toEqual(Array(5).fill({ pp_ResponseCode: "000", pp_ResponseMessage: "Received" }));
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
    expect(
      (await pool.query("SELECT duplicates FROM payment_events WHERE provider='jazzcash-page' AND payment_id=$1", [pay.id])).rows,
    ).toEqual([{ duplicates: 4 }]);
  });
  it("returns money only after staff have done it in the portal", async () => {
    const o = await open();
    jazz.next = "approve";
    await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine });
    const order = (await o.c.checkout.get(o.checkout.id)).order!;
    const r = await env.admin.orders.refund(order.id, { amount: 1000 }, "jazz-refund");
    expect(r.status).toBe("pending");
    await env.admin.refunds.payout(r.refunds[0]!.id, { status: "succeeded", bankReference: "JC-REF-1" });
    expect((await env.admin.orders.get(order.id)).refunded).toBe(1000);
  });
  it("releases the goods when a customer never confirms, and returns a payment that comes after they are gone", async () => {
    const o = await open();
    jazz.next = "ask";
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "jazzcash", details: mine });
    await o.c.checkout.cancel(o.checkout.id); // JazzCash cannot be told, but the customer does not have to wait for it.
    expect((await env.stock(o.product.id)).reserved).toBe(0);
    await env.admin.inventory.adjust(o.product.variants[0]!.id, { delta: -5, reason: "sold" });
    Object.assign(jazz.transactions.get(pay.providerRef)!, { status: "Completed", code: "121" });
    await env.admin.payments.sync(pay.id!);
    expect((await pool.query("SELECT status, amount FROM refunds WHERE payment_id=$1", [pay.id])).rows).toEqual([
      { status: "pending", amount: o.checkout.total },
    ]);
    expect((await env.admin.transfers.list({ direction: "out", status: "pending" })).length).toBeGreaterThan(0);
  });
});

describe("Easypaisa", () => {
  const mine = { mobileNumber: "0345 1234567" };
  it("converts amounts without rounding errors", () => {
    for (const [rupees, paisa] of [
      ["1234.5", 123450],
      ["0.07", 7],
      ["1001.50", 100150],
      ["999999.99", 99999999],
      ["12", 1200],
      ["1.100", 110],
    ] as const)
      expect(toPaisa(rupees)).toBe(paisa);
    for (const bad of ["", "abc", "-5", "1,000", "1.234", undefined]) expect(toPaisa(bad)).toBeNull();
    for (const n of [1, 7, 99, 100, 101, 123456789]) expect(toPaisa(toRupees(n))).toBe(n);
  });
  it("is paid in the app and checked with a second question", async () => {
    const o = await open(100_150);
    easy.next = "approve";
    easy.seen.length = 0;
    expect((await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa", details: mine })).status).toBe("succeeded");
    expect(easy.seen.map((r) => r.url)).toEqual([
      "/easy/initiate-ma-transaction",
      "/easy/inquire-transaction",
      "/easy/inquire-transaction",
    ]);
    expect(easy.seen[0].body).toMatchObject({
      storeId: "77",
      transactionAmount: toRupees(o.checkout.total),
      transactionType: "MA",
      mobileAccountNo: "03451234567",
    });
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
  });
  it("lets the browser go while the customer confirms on the phone", async () => {
    const o = await open();
    easy.next = "slow";
    const began = Date.now();
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa", details: mine });
    expect(pay.status).toBe("pending");
    expect(Date.now() - began).toBeLessThan(12_000);
    easy.seen.length = 0;
    expect((await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa", details: mine })).status).toBe("pending");
    expect(easy.seen.map((r) => r.url)).toEqual(["/easy/inquire-transaction"]); // Looked, did not ask for money again.
    easy.transactions.get(pay.providerRef)!.status = "PAID";
    expect((await o.c.payments.verify(o.checkout.id)).status).toBe("completed");
  }, 20_000);
  it("explains a low balance, and treats a broken gateway as unknown", async () => {
    const o = await open();
    easy.next = "poor";
    expect(await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa", details: mine })).toMatchObject({
      status: "failed",
      failure: "The Easypaisa account does not have enough balance",
    });
    easy.next = "broken";
    expect(await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa", details: mine })).toMatchObject({
      status: "pending",
    });
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
  });
  it("refuses a paid answer with another amount", async () => {
    const o = await open();
    easy.next = "slow";
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa", details: mine });
    Object.assign(easy.transactions.get(pay.providerRef)!, { status: "PAID", amount: "1.00" });
    expect(await code(o.c.payments.verify(o.checkout.id))).toBe("PAYMENT_FAILED");
    expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
  }, 20_000);
  it.each([
    ["payment", { orderId: "E0000000000000000000" }],
    ["shop", { storeId: "78" }],
    ["payment, because it has no order number", { orderId: undefined }],
    ["shop, because it has no store number", { storeId: undefined }],
    ["amount, because it has none", { transactionAmount: undefined }],
  ])(
    "does not believe a paid answer about another %s",
    async (_what, other) => {
      const o = await open();
      easy.next = "slow";
      const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa", details: mine });
      easy.transactions.get(pay.providerRef)!.status = "PAID";
      easy.other = other;
      await o.c.payments.verify(o.checkout.id).catch(() => undefined);
      expect((await o.c.checkout.get(o.checkout.id)).order).toBeNull();
      expect((await state(o.checkout.id))[0].status).toBe("pending");
      easy.other = {};
      expect((await o.c.payments.verify(o.checkout.id)).status).toBe("completed");
    },
    20_000,
  );
  it("gives a token for paying at a shop and keeps the goods for a day", async () => {
    const o = await open();
    const pay = await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa-shop", details: mine });
    expect(pay.action).toMatchObject({ type: "instructions", reference: "98765432" });
    expect((await o.c.payments.create({ checkoutId: o.checkout.id, provider: "easypaisa-shop", details: mine })).action).toMatchObject({
      reference: "98765432",
    });
    expect(new Date((await o.c.checkout.get(o.checkout.id)).expiresAt).getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    // The customer may go to the shop hours later, and nobody tells us. The order must not take hours more.
    await pool.query("UPDATE payments SET created_at=now() - interval '12 hours', next_check_at=now() WHERE id=$1", [pay.id]);
    await env.payments.work();
    const wait = (await pool.query("SELECT extract(epoch FROM next_check_at - now())::int AS seconds FROM payments WHERE id=$1", [pay.id]))
      .rows;
    expect(wait[0].seconds).toBeGreaterThan(500);
    expect(wait[0].seconds).toBeLessThanOrEqual(600);
    easy.transactions.get(pay.providerRef)!.status = "PAID";
    await pool.query("UPDATE payments SET next_check_at=now() WHERE id=$1", [pay.id]);
    await env.payments.work();
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
  });
  it("accepts no webhooks, because there is no signature to check", async () => {
    expect((await env.raw("POST", "/webhooks/easypaisa", {}, { orderId: "x", transactionStatus: "PAID" })).status).toBe(404);
  });
});

describe("customers who change their mind while the gateway still waits for them", () => {
  const phone = { mobileNumber: "03451234567" };
  const ask = async (c: ReturnType<Env["shop"]>, checkoutId: string) => {
    easy.next = "slow";
    return c.payments.create({ checkoutId, provider: "easypaisa", details: phone });
  };
  const confirmOnPhone = (ref: string) => {
    easy.transactions.get(ref)!.status = "PAID";
  };
  /** The worker asks again after a while. Nobody has told us anything: Easypaisa sends no messages. */
  const later = async () => {
    await pool.query("UPDATE payments SET next_check_at=now() WHERE next_check_at IS NOT NULL");
    await env.payments.work();
  };
  const orders = async (ids: string[]) =>
    (await pool.query("SELECT checkout_id FROM orders WHERE checkout_id = ANY($1)", [ids])).rows.map((r) => r.checkout_id);

  it("finds the first payment when it is confirmed after another method was chosen", async () => {
    const o = await open();
    const first = await ask(o.c, o.checkout.id);
    jazz.next = "ask";
    await o.c.payments.create({
      checkoutId: o.checkout.id,
      provider: "jazzcash",
      details: { mobileNumber: "03001234567", cnicLast6: "345678" },
    });
    expect((await state(o.checkout.id)).map((p) => p.status)).toEqual(["cancelled", "pending"]);
    confirmOnPhone(first.providerRef);
    await later();
    expect((await o.c.checkout.get(o.checkout.id)).status).toBe("completed");
    expect((await state(o.checkout.id)).map((p) => p.status)).toEqual(["succeeded", "cancelled"]);
  }, 20_000);
  it("gives the last piece to the first checkout when that one is paid, and ends the second", async () => {
    const c = env.shop();
    const product = await env.product(1, 99_950);
    await c.cart.add(product.id);
    const input = { email: "pk@example.com", shippingAddress: address, shippingMethodId: env.shippingMethodId };
    const one = await c.checkout.create(input);
    const first = await ask(c, one.id);
    await c.checkout.cancel(one.id);
    const two = await c.checkout.create({ ...input, note: "Ring the bell" });
    const second = await ask(c, two.id);
    confirmOnPhone(first.providerRef);
    await later();
    expect(await orders([one.id, two.id])).toEqual([one.id]);
    expect((await c.checkout.get(two.id)).status).toBe("cancelled");
    expect(await code(c.payments.create({ checkoutId: two.id, provider: "easypaisa", details: phone }))).toBe("CONFLICT");
    expect(await env.stock(product.id)).toEqual({ on_hand: 0, reserved: 0 });
    // The second request is confirmed as well. It is found and goes back.
    confirmOnPhone(second.providerRef);
    await later();
    expect(await orders([one.id, two.id])).toEqual([one.id]);
    expect((await pool.query("SELECT amount, status FROM refunds WHERE payment_id=$1", [second.id])).rows).toEqual([
      { amount: two.total, status: "pending" },
    ]);
  }, 40_000);
  it("stops asking when the gateway says no, and after two days", async () => {
    const watched = async (id: string) =>
      (await pool.query("SELECT watch_until IS NOT NULL AS watched FROM payments WHERE id=$1", [id])).rows[0].watched;
    const o = await open();
    const declined = await ask(o.c, o.checkout.id);
    await o.c.checkout.cancel(o.checkout.id);
    expect(await watched(declined.id!)).toBe(true);
    easy.transactions.get(declined.providerRef)!.status = "FAILED";
    await later();
    expect(await watched(declined.id!)).toBe(false);

    const quiet = await open();
    const forgotten = await ask(quiet.c, quiet.checkout.id);
    await quiet.c.checkout.cancel(quiet.checkout.id);
    await later();
    expect(await watched(forgotten.id!)).toBe(true);
    await pool.query(
      "UPDATE payments SET created_at=created_at - interval '47 hours', watch_until=watch_until - interval '47 hours' WHERE id=$1",
      [forgotten.id],
    );
    await later();
    expect(await watched(forgotten.id!)).toBe(false);
    easy.seen.length = 0;
    await later();
    expect(easy.seen.filter((r) => r.body.orderId === forgotten.providerRef)).toEqual([]);
  }, 40_000);
});

describe("both", () => {
  it("are offered only to stores that sell in rupees", async () => {
    expect((await env.shop().store.get()).paymentProviders.sort()).toEqual([
      "easypaisa",
      "easypaisa-shop",
      "jazzcash",
      "jazzcash-page",
      "mock",
    ]);
    await pool.query("UPDATE stores SET currency='usd'");
    expect((await env.shop().store.get()).paymentProviders).toEqual(["mock"]);
    await pool.query("UPDATE stores SET currency='pkr'");
  });
  it("name the missing setting and never its value when the configuration is wrong", async () => {
    const { buildApp } = await import("@xevnox/commerce-server");
    await expect(
      buildApp({ pool, plugins: [jazzcashPlugin({ merchantId: "", password: "top-secret", integritySalt: "", environment: "sandbox" })] }),
    ).rejects.toThrow(/merchantId: is required; integritySalt: is required/);
    await expect(
      buildApp({ pool, plugins: [jazzcashPlugin({ merchantId: "", password: "top-secret", integritySalt: "x", environment: "sandbox" })] }),
    ).rejects.not.toThrow("top-secret");
    await expect(
      buildApp({
        pool,
        plugins: [easypaisaPlugin({ storeId: "1", accountNumber: "1", username: "u", password: "", environment: "staging" })],
      }),
    ).rejects.toThrow("password: is required");
  });
});

describe("email over SMTP", () => {
  const message = { to: "customer@example.com", subject: "Order #1 confirmed", text: "Thank you", html: "<p>Thank you</p>" };
  async function mailServer(options: SMTPServerOptions) {
    const received: string[] = [];
    const server = new SMTPServer({
      ...options,
      onData: (stream, _session, done) => {
        let text = "";
        stream.on("data", (d) => {
          text += d;
        });
        stream.on("end", () => {
          received.push(text);
          done();
        });
      },
    });
    server.on("error", () => undefined);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return { received, port: (server.server.address() as AddressInfo).port, close: () => server.close() };
  }
  it("signs in over an encrypted connection, and refuses strangers' certificates and servers that cannot encrypt", async () => {
    const dir = await mkdtemp(join(tmpdir(), "xev-cert-"));
    const files = ["-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")];
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        ...files,
      ],
      { stdio: "ignore" },
    );
    const [key, cert] = [await readFile(join(dir, "key.pem"), "utf8"), await readFile(join(dir, "cert.pem"), "utf8")];
    let encrypted = false;
    const server = await mailServer({
      key,
      cert,
      onAuth: (a, session, done) => {
        encrypted = session.secure;
        done(a.password === "mail-pass" ? null : new Error("wrong password"), { user: a.username });
      },
    });
    const options = { host: "127.0.0.1", port: server.port, user: "shop", password: "mail-pass", from: "Shop <orders@example.com>" };
    const stranger = smtpEmail(options);
    await expect(stranger.send(message, "k1")).rejects.toThrow(/certificate/i);
    const wrong = smtpEmail({ ...options, ca: cert, password: "guess" });
    await expect(wrong.send(message, "k2")).rejects.toThrow(/wrong password|Invalid login/);
    expect(server.received).toHaveLength(0);
    const good = smtpEmail({ ...options, ca: cert });
    await good.send(message, "k3");
    expect([encrypted, server.received.length]).toEqual([true, 1]);

    const plain = await mailServer({ authOptional: true, disabledCommands: ["STARTTLS", "AUTH"] });
    const unsafe = smtpEmail({ host: "127.0.0.1", port: plain.port, from: "orders@example.com" });
    await expect(unsafe.send(message, "k4")).rejects.toThrow();
    expect(plain.received).toHaveLength(0);
    for (const c of [stranger, wrong, good, unsafe, server, plain]) c.close();
  });
  it("carries an order confirmation from the database to the mail server", async () => {
    const plain = await mailServer({ authOptional: true, disabledCommands: ["STARTTLS", "AUTH"] });
    const { buildApp } = await import("@xevnox/commerce-server");
    const { app, worker } = await buildApp({
      pool,
      plugins: [smtpPlugin({ host: "127.0.0.1", port: plain.port, from: "Shop <orders@example.com>", allowInsecure: true })],
    });
    await worker.runOnce();
    await app.close();
    const mail = plain.received.find((m) => m.includes("Order #1001 confirmed"))!;
    expect(mail).toContain("To: pk@example.com");
    expect(mail).toMatch(/^From: .* <orders@example\.com>/m);
    expect(mail).toMatch(/Message-ID: <xevnox-email-store_\w+-\d+@example\.com>/);
    expect(mail).toContain("multipart/alternative");
    plain.close();
  });
});
