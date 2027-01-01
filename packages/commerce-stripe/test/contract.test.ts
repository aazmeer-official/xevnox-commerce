import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { stripeProvider } from "../src/index.js";

/**
 * Runs against stripe-mock, Stripe's own server that checks every request against the official API description.
 * It keeps no state and moves no money, so it proves that our requests are valid, not that a payment works.
 *   docker run -p 12111:12111 stripe/stripe-mock      then      STRIPE_MOCK=127.0.0.1:12111 pnpm vitest run contract
 */
const [host, port] = (process.env.STRIPE_MOCK ?? "").split(":");
describe.skipIf(!host)("the requests we send to Stripe", () => {
  const client = new Stripe("sk_test_123", { host, port: Number(port), protocol: "http", telemetry: false });
  const provider = stripeProvider({ secretKey: "sk_test_123", webhookSecret: "whsec_x", client });
  const range = { from: new Date("2026-01-01"), to: new Date("2026-01-02") };

  it("are checked for real: an unknown field is refused", async () => {
    await expect(client.paymentIntents.create({ amount: 100, currency: "usd", made_up: 1 } as never)).rejects.toThrow(
      /additional properties|made_up/i,
    );
  });
  it("are valid for payments", async () => {
    const intent = await provider.createIntent({
      amount: 1200,
      currency: "usd",
      idempotencyKey: "pay_1",
      metadata: { paymentId: "pay_1" },
      customer: { email: "a@example.com" },
      details: {},
      expiresAt: new Date(),
      repeated: false,
    });
    expect(intent).toMatchObject({
      ref: expect.stringMatching(/^pi_/),
      clientSecret: expect.any(String),
      amount: expect.any(Number),
      currency: expect.stringMatching(/^[a-z]{3}$/),
    });
    expect((await provider.retrieveIntent(intent.ref)).ref).toMatch(/^pi_/);
    expect(["pending", "succeeded", "cancelled", "failed"]).toContain(await provider.cancelIntent(intent.ref));
    expect((await provider.listTransactions!(range))[0]).toMatchObject({ ref: expect.stringMatching(/^pi_/), createdAt: expect.any(Date) });
  });
  it("are valid for the question whether the key works", async () => {
    expect(await provider.check!()).toBe("test mode, no real money");
  });
  it("are valid for refunds", async () => {
    const refund = await provider.refund!({ ref: "pi_123", amount: 100, currency: "usd", idempotencyKey: "re_ours" });
    expect(refund.ref).toMatch(/^re_/);
    expect(["pending", "succeeded", "failed"]).toContain(
      (await provider.retrieveRefund!({ ref: refund.ref, paymentRef: "pi_123" })).status,
    );
    expect((await provider.listRefunds!(range))[0]).toMatchObject({ ref: expect.stringMatching(/^re_/) });
  });
});
