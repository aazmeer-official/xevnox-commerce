import {
  CommerceError,
  definePlugin,
  type IntentStatus,
  type PaymentProvider,
  type ProviderEvent,
  type RefundStatus,
} from "@xevnox/commerce-server";
import Stripe from "stripe";
import { z } from "zod";

/** "processing", "requires_action" and "requires_payment_method" are all still pending: the same intent can succeed later. */
export const intentStatus = (s: Stripe.PaymentIntent.Status): IntentStatus =>
  s === "succeeded" ? "succeeded" : s === "canceled" ? "cancelled" : "pending";
export const refundStatus = (s: string | null | undefined): RefundStatus =>
  s === "succeeded" ? "succeeded" : s === "failed" || s === "canceled" ? "failed" : "pending";
/** An inquiry that ends without a dispute ("warning_closed") costs nothing, so it counts as won. */
export const disputeStatus = (s: string): "open" | "won" | "lost" =>
  s === "lost" ? "lost" : s === "won" || s === "warning_closed" || s === "prevented" ? "won" : "open";
const id = (v: string | { id: string } | null | undefined): string => (typeof v === "string" ? v : (v?.id ?? ""));
/**
 * These have three decimals at Stripe, the last of which must be 0. We count them in hundredths: 5.20 KWD are 520 here and 5200 there.
 * In every other currency Stripe counts as minorDigits() in the server does.
 */
const THREE_DECIMALS = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);
const factor = (currency: string) => (THREE_DECIMALS.has(currency.toLowerCase()) ? 10 : 1);
const ours = (x: { amount: number; currency: string }) => x.amount / factor(x.currency);
const toIntent = (i: Stripe.PaymentIntent) => ({
  ref: i.id,
  clientSecret: i.client_secret ?? "",
  status: intentStatus(i.status),
  amount: ours(i),
  currency: i.currency,
  paymentId: i.metadata?.paymentId,
});

export interface StripeOptions {
  secretKey: string;
  /** Several secrets may be valid for a while, so the secret can be rolled in Stripe without losing a message. */
  webhookSecret: string | string[];
  client?: Stripe;
}
export function stripeProvider(options: StripeOptions): PaymentProvider {
  const stripe = options.client ?? new Stripe(options.secretKey, { maxNetworkRetries: 2, timeout: 10_000 });
  const secrets = [options.webhookSecret].flat();
  const live = /^(sk|rk)_live_/.test(options.secretKey);

  /** Checks the signature and its age (Stripe's library refuses anything older than five minutes). */
  const verify = (rawBody: Buffer, signature: string): Stripe.Event => {
    let problem: unknown;
    for (const secret of secrets) {
      try {
        const event = stripe.webhooks.constructEvent(rawBody, signature, secret);
        if (event.livemode !== live)
          throw new Error(`a ${event.livemode ? "live" : "test"} event reached a server with a ${live ? "live" : "test"} key`);
        return event;
      } catch (e) {
        problem = e;
      }
    }
    throw problem;
  };

  return {
    name: "stripe",
    async createIntent({ amount, currency, idempotencyKey, metadata }) {
      // Stripe's pages disagree whether its amounts have decimals. A wrong guess would charge a hundredth or a hundred times the price.
      if (currency === "ugx") throw new CommerceError("VALIDATION_ERROR", "Card payments in UGX are not supported");
      // Written with two decimals like most currencies, but Stripe cannot charge a part of a króna.
      if (currency === "isk" && amount % 100)
        throw new CommerceError("VALIDATION_ERROR", "Card payments in ISK need a whole amount. Please choose another way to pay");
      try {
        return toIntent(
          await stripe.paymentIntents.create(
            { amount: amount * factor(currency), currency, metadata, automatic_payment_methods: { enabled: true } },
            { idempotencyKey },
          ),
        );
      } catch (e) {
        // Too small when a gift card covers almost everything, and too large from 999,999.99 upwards.
        const limit = (e as { code?: string }).code?.match(/^amount_too_(small|large)$/)?.[1];
        if (limit)
          throw new CommerceError(
            "VALIDATION_ERROR",
            `The amount is too ${limit} for this payment method. Please choose another way to pay`,
          );
        throw e;
      }
    },
    async retrieveIntent(ref) {
      return toIntent(await stripe.paymentIntents.retrieve(ref));
    },
    async cancelIntent(ref) {
      try {
        return intentStatus((await stripe.paymentIntents.cancel(ref)).status);
      } catch {
        // Already paid, already cancelled or still processing. The payment itself says which.
        return intentStatus((await stripe.paymentIntents.retrieve(ref)).status);
      }
    },
    async refund({ ref, amount, currency, idempotencyKey }) {
      // Stripe forgets idempotency keys after a day, but a refund may be continued later than that. Our id in its metadata never expires.
      // Iterating reads every page. One request would show the newest 100 only, and an older refund would be paid out again.
      for await (const r of stripe.refunds.list({ payment_intent: ref, limit: 100 }))
        if (r.metadata?.refundId === idempotencyKey)
          return { ref: r.id, status: refundStatus(r.status), failure: r.failure_reason ?? undefined };
      try {
        const r = await stripe.refunds.create(
          { payment_intent: ref, amount: amount * factor(currency), metadata: { refundId: idempotencyKey } },
          { idempotencyKey },
        );
        return { ref: r.id, status: refundStatus(r.status), failure: r.failure_reason ?? undefined };
      } catch (e) {
        // Stripe understood the request and said no. Asking again would get the same answer, so the refund has failed.
        if (e instanceof Stripe.errors.StripeInvalidRequestError || e instanceof Stripe.errors.StripeCardError)
          return { ref: "", status: "failed", failure: e.message };
        throw e;
      }
    },
    async retrieveRefund({ ref }) {
      const r = await stripe.refunds.retrieve(ref);
      return { status: refundStatus(r.status), failure: r.failure_reason ?? undefined };
    },
    parseWebhook(rawBody, headers) {
      const event = verify(rawBody, String(headers["stripe-signature"] ?? ""));
      return toProviderEvent(event);
    },
    async check() {
      await stripe.paymentIntents.list({ limit: 1 });
      return live ? "live mode" : "test mode, no real money";
    },
    async listTransactions({ from, to }) {
      const all = [];
      for await (const i of stripe.paymentIntents.list({
        created: { gte: Math.floor(from.getTime() / 1000), lt: Math.ceil(to.getTime() / 1000) },
        limit: 100,
      }))
        all.push({
          ref: i.id,
          amount: ours(i),
          currency: i.currency,
          status: intentStatus(i.status),
          createdAt: new Date(i.created * 1000),
          paymentId: i.metadata?.paymentId,
        });
      return all;
    },
    async listRefunds({ from, to }) {
      const all = [];
      for await (const r of stripe.refunds.list({
        created: { gte: Math.floor(from.getTime() / 1000), lt: Math.ceil(to.getTime() / 1000) },
        limit: 100,
      }))
        all.push({
          ref: r.id,
          paymentRef: id(r.payment_intent),
          amount: ours(r),
          status: refundStatus(r.status),
          createdAt: new Date(r.created * 1000),
          refundId: r.metadata?.refundId,
        });
      return all;
    },
  };
}

/** Everything we do not act on becomes null and is acknowledged, so Stripe does not send it again. */
export function toProviderEvent(event: Stripe.Event): ProviderEvent | null {
  switch (event.type) {
    case "payment_intent.succeeded":
    case "payment_intent.canceled":
    case "payment_intent.payment_failed": {
      const i = event.data.object;
      return { id: event.id, ref: i.id, type: "payment.updated", paymentId: i.metadata?.paymentId, amount: ours(i), currency: i.currency };
    }
    case "refund.created":
    case "refund.updated":
    case "refund.failed": {
      const r = event.data.object;
      const ref = id(r.payment_intent);
      if (!ref) return null; // A refund of something that was not a PaymentIntent cannot be ours.
      return {
        id: event.id,
        ref,
        type: "refund.updated",
        refund: { ref: r.id, status: refundStatus(r.status), amount: ours(r), refundId: r.metadata?.refundId },
      };
    }
    case "charge.dispute.created":
    case "charge.dispute.closed": {
      const d = event.data.object;
      const ref = id(d.payment_intent);
      if (!ref) return null;
      return { id: event.id, ref, type: "dispute.updated", dispute: { ref: d.id, status: disputeStatus(d.status), amount: ours(d) } };
    }
    default:
      return null;
  }
}

const secret = z.string().startsWith("whsec_", "must start with whsec_");
export const stripePlugin = definePlugin({
  name: "stripe",
  version: "0.2.0",
  description: "Cards and wallets through Stripe",
  permissions: ["payments"],
  config: z
    .object({
      secretKey: z.string().regex(/^(sk|rk)_/, "must be a Stripe secret key"),
      webhookSecret: z.union([secret, z.array(secret).min(1)]),
    })
    .strict(),
  setup(context, config) {
    context.addPaymentProvider(stripeProvider(config));
  },
});
