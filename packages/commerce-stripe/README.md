# @xevnox/commerce-stripe

On npm this is part of the package `xevnox`: `npm install xevnox`, and import from `xevnox/stripe`.

Stripe payments for `@xevnox/commerce-server`. Add it to `xevnox.config.mjs`:

```ts
import { stripePlugin } from "@xevnox/commerce-stripe";

export default {
  plugins: [stripePlugin({ secretKey: process.env.STRIPE_SECRET_KEY!, webhookSecret: process.env.STRIPE_WEBHOOK_SECRET! })],
};
```

In the Stripe dashboard add a webhook for `https://YOUR-API/webhooks/stripe` with these events:

- `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`
- `refund.created`, `refund.updated`, `refund.failed`
- `charge.dispute.created`, `charge.dispute.closed`

`webhookSecret` also takes an array of secrets, so you can change the secret without losing an event.

## What it does

- The amount always comes from the server. The browser only receives the `clientSecret` of one payment.
- Every webhook signature is checked, test events are refused by a live server and the other way round, and the payment is read again from Stripe before an order is created.
- Payments, refunds and cancellations carry idempotency keys. After a lost answer the refund is looked up before it is sent again.
- Disputes appear in the dashboard. A lost dispute is booked as a chargeback.
- Reconciliation compares every payment and refund of a period with Stripe.

## Which cards and countries

Stripe decides which cards, wallets and currencies your account can use. Stripe accounts are not offered to businesses in every country, so check [stripe.com/global](https://stripe.com/global) first. This package does not add local Pakistani methods to Stripe. For those see `@xevnox/commerce-jazzcash`, `@xevnox/commerce-easypaisa` and the built-in bank transfer.

## How it is tested

Against a stand-in that behaves like Stripe (lost answers, repeated and wrong events, disputes), and against [stripe-mock](https://github.com/stripe/stripe-mock), Stripe's own server that checks every request against the official API description. No real Stripe account was used. Run a few payments with your own test keys before you go live.
