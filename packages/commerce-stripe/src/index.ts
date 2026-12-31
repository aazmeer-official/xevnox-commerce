import { definePlugin, type IntentStatus, type PaymentProvider, type RefundStatus } from "@xevnox/commerce-server";
import Stripe from "stripe";
import { z } from "zod";

/** "processing", "requires_action" and "requires_payment_method" are all still pending: the same intent can succeed later. */
export const intentStatus = (s: Stripe.PaymentIntent.Status): IntentStatus =>
  s === "succeeded" ? "succeeded" : s === "canceled" ? "cancelled" : "pending";
export const refundStatus = (s: string | null | undefined): RefundStatus =>
  s === "succeeded" ? "succeeded" : s === "failed" || s === "canceled" ? "failed" : "pending";
const toIntent = (i: Stripe.PaymentIntent) => ({
  ref: i.id,
  clientSecret: i.client_secret ?? "",
  status: intentStatus(i.status),
  amount: i.amount,
  currency: i.currency,
});

export interface StripeOptions {
  secretKey: string;
  webhookSecret: string;
  client?: Stripe;
}
export function stripeProvider(options: StripeOptions): PaymentProvider {
  const stripe = options.client ?? new Stripe(options.secretKey, { maxNetworkRetries: 2, timeout: 10_000 });
  return {
    name: "stripe",
    async createIntent({ amount, currency, idempotencyKey, metadata }) {
      return toIntent(
        await stripe.paymentIntents.create(
          { amount, currency, metadata, automatic_payment_methods: { enabled: true } },
          { idempotencyKey },
        ),
      );
    },
    async retrieveIntent(ref) {
      return toIntent(await stripe.paymentIntents.retrieve(ref));
    },
    async cancelIntent(ref) {
      try {
        return intentStatus((await stripe.paymentIntents.cancel(ref)).status);
      } catch {
        return intentStatus((await stripe.paymentIntents.retrieve(ref)).status);
      }
    },
    async refund({ ref, amount, idempotencyKey }) {
      const r = await stripe.refunds.create({ payment_intent: ref, amount, metadata: { refundId: idempotencyKey } }, { idempotencyKey });
      return { ref: r.id, status: refundStatus(r.status) };
    },
    parseWebhook(rawBody, headers) {
      const event = stripe.webhooks.constructEvent(rawBody, String(headers["stripe-signature"] ?? ""), options.webhookSecret);
      switch (event.type) {
        case "payment_intent.succeeded":
        case "payment_intent.canceled":
        case "payment_intent.payment_failed":
          return { id: event.id, ref: event.data.object.id, type: "payment.updated" };
        case "refund.created":
        case "refund.updated":
        case "refund.failed": {
          const r = event.data.object;
          const ref = typeof r.payment_intent === "string" ? r.payment_intent : (r.payment_intent?.id ?? "");
          return {
            id: event.id,
            ref,
            type: "refund.updated",
            refund: { ref: r.id, status: refundStatus(r.status), amount: r.amount, refundId: r.metadata?.refundId },
          };
        }
        default:
          return null;
      }
    },
  };
}

export const stripePlugin = definePlugin({
  name: "stripe",
  version: "0.1.0",
  config: z
    .object({
      secretKey: z.string().regex(/^(sk|rk)_/, "must be a Stripe secret key"),
      webhookSecret: z.string().startsWith("whsec_", "must start with whsec_"),
    })
    .strict(),
  setup(context, config) {
    context.addPaymentProvider(stripeProvider(config));
  },
});
