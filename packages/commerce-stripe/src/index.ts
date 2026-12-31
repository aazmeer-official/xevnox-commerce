import type { IntentStatus, PaymentProvider } from "@xevnox/commerce-server";
import Stripe from "stripe";

const intentStatus = (s: Stripe.PaymentIntent.Status): IntentStatus =>
  s === "succeeded" ? "succeeded" : s === "canceled" ? "cancelled" : "pending";
const refundStatus = (s: string | null | undefined) =>
  s === "succeeded" ? ("succeeded" as const) : s === "failed" || s === "canceled" ? ("failed" as const) : ("pending" as const);
const toIntent = (i: Stripe.PaymentIntent) => ({ ref: i.id, clientSecret: i.client_secret ?? "", status: intentStatus(i.status), amount: i.amount, currency: i.currency });

export function stripeProvider(options: { secretKey: string; webhookSecret: string; client?: Stripe }): PaymentProvider {
  const stripe = options.client ?? new Stripe(options.secretKey, { maxNetworkRetries: 2, timeout: 10_000 });
  return {
    name: "stripe",
    async createIntent({ amount, currency, idempotencyKey, metadata }) {
      return toIntent(await stripe.paymentIntents.create({ amount, currency, metadata, automatic_payment_methods: { enabled: true } }, { idempotencyKey }));
    },
    async retrieveIntent(ref) { return toIntent(await stripe.paymentIntents.retrieve(ref)); },
    async cancelIntent(ref) {
      try { return intentStatus((await stripe.paymentIntents.cancel(ref)).status); }
      catch { return intentStatus((await stripe.paymentIntents.retrieve(ref)).status); }
    },
    async refund({ ref, amount, idempotencyKey }) {
      const r = await stripe.refunds.create({ payment_intent: ref, amount }, { idempotencyKey });
      return { ref: r.id, status: refundStatus(r.status) };
    },
    parseWebhook(rawBody, headers) {
      const event = stripe.webhooks.constructEvent(rawBody, String(headers["stripe-signature"] ?? ""), options.webhookSecret);
      if (event.type === "payment_intent.succeeded" || event.type === "payment_intent.canceled" || event.type === "payment_intent.payment_failed")
        return { id: event.id, ref: event.data.object.id, type: "payment.updated" };
      if (event.type === "refund.updated" || event.type === "refund.failed") {
        const r = event.data.object;
        const ref = typeof r.payment_intent === "string" ? r.payment_intent : (r.payment_intent?.id ?? "");
        return { id: event.id, ref, type: "refund.updated", refund: { ref: r.id, status: refundStatus(r.status) } };
      }
      return null;
    },
  };
}
